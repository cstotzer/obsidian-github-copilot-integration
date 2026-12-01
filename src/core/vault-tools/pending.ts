// The plans waiting for their approved write (vault-tools; design.md of
// vault-write-tools, Decision 3, ADR 0022), by tool call id. The rule's
// prepare puts a plan, the tool's handler takes it, and the broker releases
// it when the card is denied or the turn ends. Never saved.

import type { PlannedWrite } from './plan';

/** A backstop only: the broker releases plans with their card and turn. */
export const MAX_PENDING_WRITES = 20;

export interface WritePlan extends PlannedWrite {
  toolCallId: string;
  preparedAt: number;
}

export class PendingWrites {
  private readonly plans = new Map<string, WritePlan>();

  get size(): number {
    return this.plans.size;
  }

  /** Keeps the plan; beyond the cap, the oldest plan is dropped (its handler then writes nothing). */
  put(plan: WritePlan): void {
    this.plans.delete(plan.toolCallId);
    this.plans.set(plan.toolCallId, plan);
    while (this.plans.size > MAX_PENDING_WRITES) {
      const oldest = this.plans.keys().next().value as string;
      this.plans.delete(oldest);
    }
  }

  /** Removes and returns the call's plan; undefined when there is none. */
  take(toolCallId: string): WritePlan | undefined {
    const plan = this.plans.get(toolCallId);
    this.plans.delete(toolCallId);
    return plan;
  }

  /** Drops the call's plan if it is still there. */
  release(toolCallId: string): void {
    this.plans.delete(toolCallId);
  }
}
