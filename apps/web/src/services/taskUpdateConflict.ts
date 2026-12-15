import type { TaskActivityField, TaskHandoffValues } from '../types/contracts';

export class TaskUpdateConflict extends Error {
  constructor(public readonly current: TaskHandoffValues, public readonly fields: TaskActivityField[]) {
    super('This task changed while you were editing it.');
  }
}
