import fs from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from '@playwright/test';

test.describe('BenchPass End-to-End S0 -> S5 Browser Walkthrough', () => {
  test('walks full S0 -> S5 flow including ngspice, circuitjs1 iframe, G2 short lockout, replicad STL, brief export, and project Save/Open', async ({
    page,
  }, testInfo) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');

    // S0 Landing Gallery: mode tabs, Smart Board picker, and visual starter cards
    await expect(page.getByRole('tab', { name: 'Paste AI / ChatGPT Notes' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Board: Auto-pick/i })).toBeVisible();
    await page.getByRole('button', { name: /Co-Pilot/i }).click();
    const optionalPcbRow = page.getByRole('button', { name: /5\. Custom PCB/i });
    await expect(optionalPcbRow).toContainText('Optional');
    await expect(optionalPcbRow).not.toContainText('Done ✓');
    await page.getByRole('button', { name: 'Close' }).click();

    // Theme toggle switches cleanly between Hardware Studio and Midnight dark
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-ui-theme', 'midnight');
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-ui-theme', 'studio');

    // Switch through Slouch Clip and CO2 Monitor via Landing Gallery -> G0 Intake, then return to Smart Plant Soil Monitor
    await page.getByRole('button', { name: /2\. Chair \/ Collar Slouch/i }).click();
    await expect(page.getByText('SEEED-XIAO-NRF52840')).toBeVisible();
    await page.getByRole('button', { name: /← Back to Examples/i }).click();
    await page.getByRole('button', { name: /3\. Desk CO₂/i }).click();
    await expect(page.getByText('SCD41-D-R2')).toBeVisible();
    await page.getByRole('button', { name: /← Back to Examples/i }).click();
    await page.getByRole('button', { name: /1\. Smart Plant Soil Monitor/i }).click();
    await expect(page.getByText('ADS1115IDGSR')).toBeVisible();
    await page.getByRole('button', { name: /Open Bench Kit & Shopping List/i }).click();
    await expect(page.getByText(/Your Ready-to-Buy Bench Shopping List/i)).toBeVisible();

    // S1: ngspice WASM simulation + isolated circuitjs1 GPL iframe (visible directly on stage)
    await page.getByRole('button', { name: /Next: Step 2/i }).click();
    await page.getByRole('button', { name: 'Run Power Stress Test' }).click();
    await expect(page.getByRole('button', { name: /✓ Power Safety/i })).toBeVisible({
      timeout: 30_000,
    });

    const sandboxFrame = page.frameLocator('iframe[title="circuitjs1 GPL Isolated Sandbox"]');
    await expect(sandboxFrame.locator('#railBadge')).toContainText('Rail: V3P3');
    await sandboxFrame.locator('#togglePulseBtn').click();
    await expect(sandboxFrame.locator('#simCanvas')).toBeVisible();

    // S2: Safety Gate G2 sub-stepper short rejection & full unlock
    await page.getByRole('button', { name: /Next: Step 3/i }).click();
    await expect(page.getByText('POWER LOCKED UNTIL CHECKS PASS')).toBeVisible();

    // Negative safety test: 0.4 ohm short triggers DIAG_POWER_SHORT and keeps power locked
    await page.getByRole('tab', { name: /2\. Short Ω/i }).click();
    await page.getByPlaceholder('Enter multimeter Ω reading (e.g. 15000)').fill('0.4');
    await page.getByRole('button', { name: 'Check Short' }).click();
    await expect(page.getByText(/Stop & Fix First:/i)).toBeVisible();
    await expect(page.getByText('POWER LOCKED UNTIL CHECKS PASS')).toBeVisible();

    // Complete G2 Checks 1..5 cleanly across sub-stepper
    await page.getByRole('tab', { name: /1\. Photo/i }).click();
    await page.getByPlaceholder('Selected photo name (or camera note)...').fill('photo://soil-bench.jpg');
    await page.getByLabel('No touching bare wires / solder bridges').check();
    await page.getByRole('button', { name: 'Save Check 1' }).click();

    await page.getByPlaceholder('Enter multimeter Ω reading (e.g. 15000)').fill('15000');
    await page.getByRole('button', { name: 'Check Short' }).click();

    await page.getByPlaceholder('Enter measured Volts (e.g. 3.85)').fill('3.3');
    await page.getByRole('button', { name: 'Check Polarity' }).click();

    await page.getByPlaceholder('Enter Ω reading (e.g. 4700)').fill('4700');
    await page.getByRole('button', { name: 'Check Data Wires' }).click();

    await page.getByPlaceholder('Amps limit (e.g. 0.10)').fill('0.10');
    await page.getByLabel('Current limit confirmed').check();
    await page.getByRole('button', { name: 'Save Limit' }).click();

    await expect(page.getByText('SAFE TO POWER ON ✓')).toBeVisible();

    // Log post-power V3P3 rail reading (Check 6/7)
    await page.getByPlaceholder(/Measure V3P3 after power on/i).fill('3.31');
    await page.getByRole('button', { name: 'Log V3P3 Voltage' }).click();
    await expect(page.getByRole('button', { name: /✓ Wire & Multimeter/i })).toBeVisible();

    // S3: Verify starter Arduino .ino drawer, load Demo Data, and pass Metric Gate G3
    await page.getByRole('button', { name: /Next: Step 4/i }).click();
    await expect(page.getByRole('button', { name: /Connect BLE/i })).toBeVisible();
    await page.getByText(/Starter Test Firmware \(\.ino/i).click();
    await expect(page.getByText(/Wire\.begin\(8, 9\)/)).toBeVisible();

    await page.getByRole('button', { name: 'Try Demo Data' }).click();
    await expect(page.getByText('ALL SENSORS FOUND ✓')).toBeVisible();
    await expect(page.getByText('soil_mv: 1420')).toBeVisible();

    await page.getByRole('button', { name: /Score Live USB Reading/i }).click();
    await expect(page.getByText('PROVEN ✓')).toBeVisible();
    await expect(page.getByRole('button', { name: /✓ USB Test & Proof/i })).toBeVisible();

    // S4: Build real generic 2-layer Carrier PCB & verify Gerbers
    await page.getByRole('button', { name: /Next: Step 5/i }).click();
    await page.getByRole('button', { name: 'Create Circuit Board Files' }).click();
    await expect(page.getByText('0 errors', { exact: true })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('button', { name: /✓ Optional PCB/i })).toBeVisible();

    await page.getByRole('button', { name: 'Verify Files (KiCad/Gerber)' }).click();
    await expect(page.getByText(/Gerber Layers: ALL PRESENT ✓/)).toBeVisible();

    // Verify Indian Local Fab preset BOM selector
    await page.getByTitle('Select PCB fab BOM preset').selectOption('lioncircuits');
    const bomDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'BOM (.csv)' }).click();
    const bomDownload = await bomDownloadPromise;
    expect(bomDownload.suggestedFilename()).toBe('lioncircuits-bom.csv');

    // S5: Generate real replicad WASM STL enclosure & export 1-Page Fab Lab Brief (.md)
    await page.getByRole('button', { name: /Next: Step 6/i }).click();
    await page.getByRole('button', { name: '1. Generate 3D Case (STL)' }).click();
    await expect(page.getByText(/Print Check: WATERTIGHT \(Ready to Print\) ✓/)).toBeVisible({
      timeout: 45_000,
    });

    await page.getByRole('button', { name: '2. Generate 1-Page Fab Lab Brief' }).click();
    await expect(page.getByRole('button', { name: /Co-Pilot \(100% Ready\)/i })).toBeVisible();
    await expect(page.getByTestId('brief-enclosure-thumb')).toBeVisible();
    await expect(page.getByTestId('brief-pcb-thumb')).toBeVisible();
    await expect(page.getByTestId('brief-pcb-thumb').locator('svg').first()).toBeVisible();

    // Also test Laser Cut DXF enclosure generation (Phase 2 V1)
    await page.locator('#s5-process').selectOption('laser');
    await page.getByRole('button', { name: '1. Generate Laser Cut Files (DXF)' }).click();
    await expect(page.getByText(/Laser Sheet: 6 Panels/)).toBeVisible();
    const dxfDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Cut Sheet (.dxf)' }).click();
    const dxfDownload = await dxfDownloadPromise;
    expect(dxfDownload.suggestedFilename()).toContain('_laser_cut.dxf');
    await page.locator('#s5-process').selectOption('fdm');
    await page.getByRole('button', { name: '1. Generate 3D Case (STL)' }).click();
    await expect(page.getByText(/Print Check: WATERTIGHT \(Ready to Print\) ✓/)).toBeVisible({
      timeout: 45_000,
    });
    await page.getByRole('button', { name: '2. Generate 1-Page Fab Lab Brief' }).click();

    const mdDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Brief (.md)' }).click();
    const mdDownload = await mdDownloadPromise;
    expect(mdDownload.suggestedFilename()).toContain('_fablab_brief.md');
    const mdPath = path.join(testInfo.outputDir, mdDownload.suggestedFilename());
    await mdDownload.saveAs(mdPath);
    const mdContent = await fs.readFile(mdPath, 'utf8');
    expect(mdContent).toContain('# Fab Lab Job Brief');

    // Export .benchpass.json snapshot via More menu, reset via reload & starter switch, and verify recovery
    await page.getByRole('button', { name: 'More ▾' }).click();
    const jsonDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Save File/i }).click();
    const jsonDownload = await jsonDownloadPromise;
    expect(jsonDownload.suggestedFilename()).toContain('.benchpass.json');
    const jsonPath = path.join(testInfo.outputDir, jsonDownload.suggestedFilename());
    await jsonDownload.saveAs(jsonPath);

    // IndexedDB auto-save recovery across page reload
    await page.reload();
    await expect(page.getByRole('button', { name: /Co-Pilot \(100% Ready\)/i })).toBeVisible();

    // Reset to Step 1 and re-open .benchpass.json file cleanly
    await page.getByRole('button', { name: 'BenchPass' }).click();
    await page.getByRole('button', { name: /1\. Smart Plant Soil Monitor/i }).click();
    await expect(page.getByRole('button', { name: /Co-Pilot \(20% Ready\)/i })).toBeVisible();

    await page.getByRole('button', { name: 'More ▾' }).click();
    const fileInput = page.locator('label:has-text("Open File") input[type="file"]');
    await fileInput.setInputFiles(jsonPath);
    await expect(page.getByRole('button', { name: /Co-Pilot \(100% Ready\)/i })).toBeVisible();

    // Step 6 -> Mentor Queue: Reviewer approval & helper assembly checklist
    await page.getByRole('button', { name: 'Open Mentor Queue →' }).click();
    await expect(page.getByText('Mentor Review Queue & Assembly Checklists')).toBeVisible();

    await page.getByRole('button', { name: 'Submit Current Brief for Review' }).click();
    await expect(page.getByText('PENDING', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Approve Machine Slot ✓' }).first().click();
    await expect(page.getByText('APPROVED', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Create Assembly Checklist' }).click();
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    await page
      .locator('label:has-text("Choose Photo") input[type="file"]')
      .first()
      .setInputFiles({ name: 'bench-step1.png', mimeType: 'image/png', buffer: tinyPng });
    await expect(page.getByAltText('Assembly step 1 wiring preview')).toBeVisible();
    await page.getByRole('button', { name: 'Verify Photo & Mark Done' }).first().click();
    await expect(page.getByText('Photo Verified ✓').first()).toBeVisible();
    await expect(page.getByAltText('Verified assembly step 1 photo')).toBeVisible();

    await page.getByRole('button', { name: '← Back to Build Step' }).click();
    await expect(page.getByText('Step 6: Create Your 3D Case & 1-Page Fab Lab Brief')).toBeVisible();

    // Header Skill Lab focused 6-tile switcher via More menu
    await page.getByRole('button', { name: 'More ▾' }).click();
    await page.getByRole('button', { name: /Skill Lab/i }).click();
    await expect(page.getByText('Skill Lab — Quick Hardware Practice')).toBeVisible();
    await page.getByRole('button', { name: /4\. RF Keepout/i }).click();
    await expect(page.getByText('Practice 4: RF Keepout & Part Stock Check')).toBeVisible();
    await page.getByRole('button', { name: '← Back to Build Step' }).click();

    // Verify Step 1 inline Add Module button inside G0 Intake / Workbench
    await page.getByRole('button', { name: 'BenchPass' }).click();
    await page.getByRole('button', { name: /Resume Workspace/i }).click();
    await expect(page.getByRole('button', { name: /\+ Add Sensor \/ Power Module/i })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('walks custom prompt "language tutor chatbot working from a desktop speaker" end to end S0 -> S5', async ({
    page,
  }, testInfo) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');

    // S0: Type real user prompt -> Spec Scan -> G0 Intake -> Bench Kit
    await page
      .getByPlaceholder(/Indoor CO2 air-quality monitor/i)
      .fill('i want to build a language tutor chatbot working from a desktop speaker');
    await page.getByRole('button', { name: 'Build My Shopping List' }).click();

    await expect(page.getByText('ESP32-S3-WROOM-1-N16R8')).toBeVisible({ timeout: 25_000 });
    await page.getByRole('button', { name: /Open Bench Kit & Shopping List/i }).click();
    await expect(page.getByText('ESP32-S3-WROOM-1-N16R8', { exact: true })).toBeVisible();
    await expect(page.getByText('ICS-43434', { exact: true })).toBeVisible();
    await expect(page.getByText('MAX98357AETE+T', { exact: true })).toBeVisible();
    await expect(page.getByText(/Mini 3W 4Ω \/ 8Ω Enclosed Speaker/i)).toBeVisible();
    await expect(page.getByText('All Parts Compatible ✓')).toBeVisible();
    await expect(page.getByRole('button', { name: /✓ Idea & Buy Kit/i })).toBeVisible();

    // S1: Dual-rail Power Stress Test (V3P3 + VBUS 5 V for speaker amp) passes ngspice WASM
    await page.getByRole('button', { name: /Next: Step 2/i }).click();
    await expect(page.getByText('VBUS', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Run Power Stress Test' }).click();
    await expect(page.getByRole('button', { name: /✓ Power Safety/i })).toBeVisible({
      timeout: 30_000,
    });

    // S2: Safety Gate G2 sub-stepper verification & unlock (non-LiPo project shows sequential step 6)
    await page.getByRole('button', { name: /Next: Step 3/i }).click();
    await page.getByPlaceholder('Selected photo name (or camera note)...').fill('photo://chatbot-speaker-bench.jpg');
    await page.getByLabel('No touching bare wires / solder bridges').check();
    await page.getByRole('button', { name: 'Save Check 1' }).click();

    await page.getByPlaceholder('Enter multimeter Ω reading (e.g. 15000)').fill('18000');
    await page.getByRole('button', { name: 'Check Short' }).click();

    await page.getByPlaceholder('Enter measured Volts (e.g. 3.85)').fill('3.3');
    await page.getByRole('button', { name: 'Check Polarity' }).click();

    await page.getByPlaceholder('Enter Ω reading (e.g. 4700)').fill('4700');
    await page.getByRole('button', { name: 'Check Data Wires' }).click();

    await page.getByPlaceholder('Amps limit (e.g. 0.10)').fill('0.10');
    await page.getByLabel('Current limit confirmed').check();
    await page.getByRole('button', { name: 'Save Limit' }).click();

    await expect(page.getByText('SAFE TO POWER ON ✓')).toBeVisible();
    await expect(page.getByText('6. Turn Power On & Verify 3.3 V Rail')).toBeVisible();
    await page.getByPlaceholder(/Measure V3P3 after power on/i).fill('3.31');
    await page.getByRole('button', { name: 'Log V3P3 Voltage' }).click();
    await expect(page.getByRole('button', { name: /✓ Wire & Multimeter/i })).toBeVisible();

    // S3: USB Test & Proof (AUDIO_KHZ=16 >= 16 kHz, clean I2S/GPIO status without false I2C mismatch)
    await page.getByRole('button', { name: /Next: Step 4/i }).click();
    await page.getByRole('button', { name: 'Try Demo Data' }).click();
    await expect(page.getByText('BOARD & STREAM ACTIVE ✓')).toBeVisible();
    await expect(page.getByText('audio_khz: 16')).toBeVisible();
    await page.getByRole('button', { name: /Score Live USB Reading/i }).click();
    await expect(page.getByText('PROVEN ✓')).toBeVisible();
    await expect(page.getByRole('button', { name: /✓ USB Test & Proof/i })).toBeVisible();

    // S4: Optional Custom PCB generation on custom chatbot BOM
    await page.getByRole('button', { name: /Next: Step 5/i }).click();
    await page.getByRole('button', { name: 'Create Circuit Board Files' }).click();
    await expect(page.getByText('0 errors', { exact: true })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('button', { name: /✓ Optional PCB/i })).toBeVisible();

    // S5: 3D Case + 1-Page Fab Lab Brief
    await page.getByRole('button', { name: /Next: Step 6/i }).click();
    await page.getByRole('button', { name: '1. Generate 3D Case (STL)' }).click();
    await expect(page.getByText(/Print Check: WATERTIGHT \(Ready to Print\) ✓/)).toBeVisible({
      timeout: 45_000,
    });
    await page.getByRole('button', { name: '2. Generate 1-Page Fab Lab Brief' }).click();
    await expect(page.getByRole('button', { name: /Co-Pilot \(100% Ready\)/i })).toBeVisible();
    await expect(page.getByTestId('brief-enclosure-thumb')).toBeVisible();
    await expect(page.getByTestId('brief-pcb-thumb')).toBeVisible();
    await expect(page.getByTestId('brief-pcb-thumb').locator('svg').first()).toBeVisible();

    const mdDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Brief (.md)' }).click();
    const mdDownload = await mdDownloadPromise;
    const mdPath = path.join(testInfo.outputDir, mdDownload.suggestedFilename());
    await mdDownload.saveAs(mdPath);
    const mdContent = await fs.readFile(mdPath, 'utf8');
    expect(mdContent).toContain('# Fab Lab Job Brief');

    expect(pageErrors).toEqual([]);
  });

  test('renders responsive mobile layout (390x844) across landing, S1, S2 sub-stepper, and menus without horizontal overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    const assertNoOverflow = async () => {
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 2);
    };

    await expect(page.getByRole('button', { name: /1\. Smart Plant Soil Monitor/i })).toBeVisible();
    await assertNoOverflow();

    // Overflow menu & Co-Pilot drawer work cleanly on narrow screens
    await page.getByRole('button', { name: 'More ▾' }).click();
    await expect(page.getByRole('button', { name: /Save File/i })).toBeVisible();
    await page.getByRole('button', { name: 'More ▾' }).click();

    await page.getByRole('button', { name: /Co-Pilot/i }).click();
    await expect(page.getByRole('button', { name: /5\. Custom PCB/i })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    // Starter -> G0 Intake -> Bench Kit -> S1 -> S2 sub-stepper
    await page.getByRole('button', { name: /1\. Smart Plant Soil Monitor/i }).click();
    await expect(page.getByText('ADS1115IDGSR')).toBeVisible();
    await assertNoOverflow();

    await page.getByRole('button', { name: /Open Bench Kit & Shopping List/i }).click();
    await expect(page.getByRole('button', { name: /✓ Idea & Buy Kit/i })).toBeVisible();
    await assertNoOverflow();

    await page.getByRole('button', { name: /Next: Step 2/i }).click();
    await page.getByRole('button', { name: 'Run Power Stress Test' }).click();
    await expect(page.getByRole('button', { name: /✓ Power Safety/i })).toBeVisible({
      timeout: 30_000,
    });
    await assertNoOverflow();

    await page.getByRole('button', { name: /Next: Step 3/i }).click();
    await expect(page.getByText('3-Minute Pre-Power Safety Gate')).toBeVisible();
    await page.getByRole('tab', { name: /2\. Short Ω/i }).click();
    await expect(page.getByPlaceholder('Enter multimeter Ω reading (e.g. 15000)')).toBeVisible();
    await assertNoOverflow();

    expect(pageErrors).toEqual([]);
  });
});
