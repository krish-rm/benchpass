export interface StockLookupResult {
  query: string;
  lcsc: string | null;
  mpn: string | null;
  source: string;
  stock: number;
  libraryType?: string;
  unitPriceUsd?: number | null;
  datasheetUrl?: string | null;
  checkedAt: string;
  fromCache: boolean;
}

interface CacheEntry {
  expiresAt: number;
  data: StockLookupResult;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const cache = new Map<string, CacheEntry>();

function normalizeLcsc(code?: string | null): string | null {
  if (!code) return null;
  const s = code.trim().toUpperCase();
  return s.startsWith('C') ? s : `C${s}`;
}

export async function lookupComponentStock(
  params: { lcsc?: string; mpn?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<StockLookupResult> {
  const lcsc = normalizeLcsc(params.lcsc);
  const mpn = params.mpn?.trim() ?? null;
  const key = `${lcsc ?? ''}::${mpn ?? ''}`;

  const hit = cache.get(key);
  if (hit && Date.now() < hit.expiresAt) {
    return { ...hit.data, fromCache: true };
  }

  let resolvedLcsc = lcsc;
  if (!resolvedLcsc && mpn) {
    // Query JLCPCB SMT search first (Spike 2 finding: covers ESP32-S3-WROOM-1 unlike jlcsearch alone)
    try {
      const res = await fetchImpl(
        'https://jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'BenchPass-API/0.1' },
          body: JSON.stringify({
            currentPage: 1,
            pageSize: 5,
            keyword: mpn,
            searchSource: 'search_component',
          }),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          data?: { componentPageInfo?: { list?: Array<{ componentCode: string; stockCount?: number }> } };
        };
        const list = json.data?.componentPageInfo?.list ?? [];
        const match = list.find((x) => (x.stockCount ?? 0) > 0) ?? list[0];
        if (match?.componentCode) resolvedLcsc = match.componentCode;
      }
    } catch {
      // Fall through to jlcsearch
    }
  }

  let result: StockLookupResult = {
    query: lcsc ?? mpn ?? '',
    lcsc: resolvedLcsc,
    mpn,
    source: 'unresolved',
    stock: 0,
    checkedAt: new Date().toISOString(),
    fromCache: false,
  };

  if (resolvedLcsc) {
    try {
      const [jlcRes, lcscRes] = await Promise.all([
        fetchImpl(
          `https://cart.jlcpcb.com/shoppingCart/smtGood/getComponentDetail?componentCode=${encodeURIComponent(resolvedLcsc)}`,
          { headers: { 'User-Agent': 'BenchPass-API/0.1' } },
        ),
        fetchImpl(
          `https://wmsc.lcsc.com/ftps/wm/product/detail?productCode=${encodeURIComponent(resolvedLcsc)}`,
          { headers: { 'User-Agent': 'BenchPass-API/0.1' } },
        ),
      ]);

      const jlcJson = jlcRes.ok
        ? ((await jlcRes.json()) as {
            data?: {
              componentModelEn?: string;
              stockCount?: number;
              componentLibraryType?: string;
              dataManualUrl?: string;
            };
          })
        : null;
      const lcscJson = lcscRes.ok
        ? ((await lcscRes.json()) as {
            result?: {
              productModel?: string;
              stockNumber?: number;
              pdfUrl?: string;
              productPriceList?: Array<{ usdPrice?: number }>;
            };
          })
        : null;

      result = {
        query: lcsc ?? mpn ?? resolvedLcsc,
        lcsc: resolvedLcsc,
        mpn: jlcJson?.data?.componentModelEn ?? lcscJson?.result?.productModel ?? mpn,
        source: jlcJson?.data ? 'jlcpcb+lcsc' : 'lcsc',
        stock: jlcJson?.data?.stockCount ?? lcscJson?.result?.stockNumber ?? 0,
        libraryType: jlcJson?.data?.componentLibraryType,
        unitPriceUsd: lcscJson?.result?.productPriceList?.[0]?.usdPrice ?? null,
        datasheetUrl: lcscJson?.result?.pdfUrl ?? jlcJson?.data?.dataManualUrl ?? null,
        checkedAt: new Date().toISOString(),
        fromCache: false,
      };
    } catch {
      // Preserve unresolved result with timestamp
    }
  }

  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data: result });
  return result;
}

export function clearStockCacheForTests(): void {
  cache.clear();
}
