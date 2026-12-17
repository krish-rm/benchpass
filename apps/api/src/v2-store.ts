import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FabLabHandoffPacket, ProjectSpecGraph } from '@benchpass/schemas';
import { BOARD_PROFILES, inferMcuFamily } from '@benchpass/schemas';

export interface ReviewComment {
  id: string;
  authorName: string;
  role: 'founder' | 'reviewer';
  text: string;
  createdAt: string;
}

export interface ReviewSubmission {
  id: string;
  projectId: string;
  projectSummary: string;
  submittedBy: string;
  submittedAt: string;
  status: 'pending' | 'approved' | 'changes_requested';
  machineSlotNote?: string;
  decidedBy?: string;
  decidedAt?: string;
  packet: FabLabHandoffPacket;
  comments: ReviewComment[];
}

export interface AssemblerStep {
  step: number;
  title: string;
  padFrom: string;
  padTo: string;
  instruction: string;
  status: 'pending' | 'completed';
  completedBy?: string;
  completedAt?: string;
  photoRef?: string;
  notes?: string;
}

export interface AssemblerWorkOrder {
  id: string;
  projectId: string;
  projectSummary: string;
  createdBy: string;
  assigneeName: string;
  createdAt: string;
  status: 'open' | 'in_progress' | 'completed';
  steps: AssemblerStep[];
}

interface V2StoreData {
  schemaVersion: 1;
  reviews: ReviewSubmission[];
  workOrders: AssemblerWorkOrder[];
}

function getDefaultStorePath(): string {
  const baseDir = process.env.BENCHPASS_DATA_DIR
    ? path.resolve(process.env.BENCHPASS_DATA_DIR)
    : process.env.VERCEL
      ? path.join(os.tmpdir(), 'benchpass-data')
      : path.resolve(process.cwd(), '.benchpass-data');
  return path.join(baseDir, 'v2_collaboration.json');
}

export class V2CollaborationStore {
  private readonly storePath: string;

  constructor(storePath = getDefaultStorePath()) {
    this.storePath = storePath;
  }

  private async read(): Promise<V2StoreData> {
    try {
      const text = await fs.readFile(this.storePath, 'utf8');
      const parsed = JSON.parse(text) as Partial<V2StoreData>;
      return {
        schemaVersion: 1,
        reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
        workOrders: Array.isArray(parsed.workOrders) ? parsed.workOrders : [],
      };
    } catch {
      return { schemaVersion: 1, reviews: [], workOrders: [] };
    }
  }

  private async write(data: V2StoreData): Promise<void> {
    await fs.mkdir(path.dirname(this.storePath), { recursive: true });
    await fs.writeFile(this.storePath, JSON.stringify(data, null, 2), 'utf8');
  }

  async listReviews(): Promise<ReviewSubmission[]> {
    const data = await this.read();
    return [...data.reviews].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  async submitReview(params: {
    submittedBy: string;
    packet: FabLabHandoffPacket;
    initialComment?: string;
  }): Promise<ReviewSubmission> {
    const data = await this.read();
    const now = new Date().toISOString();
    const id = `REV-${Date.now().toString(36).toUpperCase()}`;
    const submission: ReviewSubmission = {
      id,
      projectId: params.packet.projectId,
      projectSummary: params.packet.brief.summary,
      submittedBy: params.submittedBy.trim() || 'Founder (P1)',
      submittedAt: now,
      status: 'pending',
      packet: params.packet,
      comments: params.initialComment?.trim()
        ? [
            {
              id: `CMT-${Date.now().toString(36)}`,
              authorName: params.submittedBy.trim() || 'Founder (P1)',
              role: 'founder',
              text: params.initialComment.trim(),
              createdAt: now,
            },
          ]
        : [],
    };
    data.reviews.push(submission);
    await this.write(data);
    return submission;
  }

  async decideReview(params: {
    reviewId: string;
    reviewerName: string;
    status: 'approved' | 'changes_requested' | 'pending';
    comment?: string;
    machineSlotNote?: string;
  }): Promise<ReviewSubmission> {
    const data = await this.read();
    const rev = data.reviews.find((r) => r.id === params.reviewId);
    if (!rev) {
      throw new Error(`Review submission ${params.reviewId} not found.`);
    }
    const now = new Date().toISOString();
    rev.status = params.status;
    rev.decidedBy = params.reviewerName.trim() || 'Fab Lab Mentor (P3)';
    rev.decidedAt = now;
    if (params.machineSlotNote !== undefined) {
      rev.machineSlotNote = params.machineSlotNote.trim();
    }
    if (params.comment?.trim()) {
      rev.comments.push({
        id: `CMT-${Date.now().toString(36)}`,
        authorName: rev.decidedBy,
        role: 'reviewer',
        text: params.comment.trim(),
        createdAt: now,
      });
    }
    await this.write(data);
    return rev;
  }

  async listWorkOrders(): Promise<AssemblerWorkOrder[]> {
    const data = await this.read();
    return [...data.workOrders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createWorkOrderFromSpec(params: {
    spec: ProjectSpecGraph;
    createdBy: string;
    assigneeName?: string;
  }): Promise<AssemblerWorkOrder> {
    const { spec } = params;
    const mcuFamily = inferMcuFamily(spec);
    const profile = BOARD_PROFILES[mcuFamily];
    const mcu = spec.components.find((c) => c.role === 'mcu' && c.status !== 'removed');
    const peripherals = spec.components.filter(
      (c) => c.role !== 'mcu' && c.role !== 'lipo_battery' && c.status !== 'removed',
    );
    const i2cBus = spec.buses.find((b) => b.type === 'I2C');

    const steps: AssemblerStep[] = [];
    let stepNum = 1;

    if (mcu) {
      steps.push({
        step: stepNum++,
        title: `Solder male 2.54 mm headers onto ${mcu.id} (${profile.displayName})`,
        padFrom: `${mcu.id} bottom edge pads`,
        padTo: '2.54 mm straight header strips',
        instruction: 'Keep iron at 330°C; confirm shiny concave fillets and zero solder bridges between adjacent pins.',
        status: 'pending',
      });
    }

    for (const p of peripherals) {
      const member = i2cBus?.members.find((m) => m.componentId === p.id);
      steps.push({
        step: stepNum++,
        title: `Wire power & bus leads to ${p.id} (${p.mpn})`,
        padFrom: `${mcu?.id ?? 'MCU'} 3V3, GND${member?.address ? `, ${profile.defaultI2cPins.sda}, ${profile.defaultI2cPins.scl}` : ''}`,
        padTo: `${p.id} VIN/VDD, GND${member?.address ? ', SDA, SCL' : ''}`,
        instruction: `Route 3.3 V & GND first, then signal lines. Leave module isolated from conductive metal surfaces.`,
        status: 'pending',
      });
    }

    if (i2cBus && !i2cBus.members.some((m) => m.pullupOhms)) {
      steps.push({
        step: stepNum++,
        title: 'Add 4.7 kΩ I2C pull-up resistors',
        padFrom: '3V3 rail',
        padTo: `${profile.defaultI2cPins.sda} and ${profile.defaultI2cPins.scl}`,
        instruction: 'Solder one 4.7 kΩ 1/4W resistor from 3V3 to SDA and one from 3V3 to SCL.',
        status: 'pending',
      });
    }

    steps.push({
      step: stepNum++,
      title: 'Post-solder continuity inspection (Power OFF)',
      padFrom: '3V3 / VBAT pad',
      padTo: 'GND pad',
      instruction: 'Verify > 1 kΩ resistance with multimeter before handing back to founder; upload clear macro photo.',
      status: 'pending',
    });

    const data = await this.read();
    const order: AssemblerWorkOrder = {
      id: `WO-${Date.now().toString(36).toUpperCase()}`,
      projectId: spec.projectId,
      projectSummary: spec.concept.summary,
      createdBy: params.createdBy.trim() || 'Founder (P1)',
      assigneeName: params.assigneeName?.trim() || 'Local Technician (P4)',
      createdAt: new Date().toISOString(),
      status: 'open',
      steps,
    };
    data.workOrders.push(order);
    await this.write(data);
    return order;
  }

  async completeWorkOrderStep(params: {
    workOrderId: string;
    stepNumber: number;
    technicianName: string;
    photoRef: string;
    notes?: string;
  }): Promise<AssemblerWorkOrder> {
    if (!params.photoRef.trim()) {
      throw new Error('Photo verification reference is required before marking an assembler step completed.');
    }
    const data = await this.read();
    const order = data.workOrders.find((w) => w.id === params.workOrderId);
    if (!order) {
      throw new Error(`Work order ${params.workOrderId} not found.`);
    }
    const step = order.steps.find((s) => s.step === params.stepNumber);
    if (!step) {
      throw new Error(`Step ${params.stepNumber} not found on work order ${params.workOrderId}.`);
    }
    step.status = 'completed';
    step.completedBy = params.technicianName.trim() || 'Local Technician (P4)';
    step.completedAt = new Date().toISOString();
    step.photoRef = params.photoRef.trim();
    step.notes = params.notes?.trim() || undefined;

    order.status = order.steps.every((s) => s.status === 'completed') ? 'completed' : 'in_progress';
    await this.write(data);
    return order;
  }
}
