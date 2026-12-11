export const PIPELINE_STAGES = [
  'Applied',
  'Screening',
  'Interview',
  'Offer',
  'Hired',
] as const;

export const ALL_STAGES = [...PIPELINE_STAGES, 'Rejected'] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];
export type ApplicationStage = (typeof ALL_STAGES)[number];

export const APPLICATION_SOURCES = [
  'LinkedIn',
  'Referral',
  'Careers Page',
  'Agency',
  'Direct',
  'Other',
] as const;

export const STALLED_THRESHOLD_DAYS = 10;

export class PipelineRuleError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 422) {
    super(message);
    this.name = 'PipelineRuleError';
    this.statusCode = statusCode;
  }
}

export function getNextStage(currentStage: ApplicationStage): PipelineStage | null {
  if (currentStage === 'Rejected' || currentStage === 'Hired') {
    return null;
  }
  const idx = PIPELINE_STAGES.indexOf(currentStage);
  if (idx === -1 || idx >= PIPELINE_STAGES.length - 1) {
    return null;
  }
  return PIPELINE_STAGES[idx + 1];
}

export function validateAdvance(
  currentStage: ApplicationStage,
  targetStage?: string
): PipelineStage {
  if (currentStage === 'Rejected') {
    throw new PipelineRuleError(
      'Cannot advance a Rejected application. Reinstate it to its previous stage first.'
    );
  }
  if (currentStage === 'Hired') {
    throw new PipelineRuleError(
      'Application is already Hired; there is no further stage to advance to.'
    );
  }

  const nextStage = getNextStage(currentStage);
  if (!nextStage) {
    throw new PipelineRuleError(`No valid next stage from ${currentStage}.`);
  }

  if (targetStage !== undefined) {
    if (!ALL_STAGES.includes(targetStage as ApplicationStage)) {
      throw new PipelineRuleError(`Unknown stage "${targetStage}".`, 400);
    }
    if (targetStage === 'Rejected') {
      throw new PipelineRuleError(
        'Use the reject action to mark an application as Rejected.'
      );
    }
    if (targetStage === currentStage) {
      throw new PipelineRuleError(`Application is already in the ${currentStage} stage.`);
    }
    if (targetStage !== nextStage) {
      const currentIdx = PIPELINE_STAGES.indexOf(currentStage);
      const targetIdx = PIPELINE_STAGES.indexOf(targetStage as PipelineStage);
      if (targetIdx < currentIdx) {
        throw new PipelineRuleError(
          `Illegal stage transition: cannot move backward from ${currentStage} to ${targetStage}. Applications advance one stage at a time.`
        );
      }
      throw new PipelineRuleError(
        `Illegal stage transition: cannot skip from ${currentStage} straight to ${targetStage}. Applications must advance one stage at a time (next valid stage is ${nextStage}).`
      );
    }
  }

  return nextStage;
}

export function validateReject(currentStage: ApplicationStage): PipelineStage {
  if (currentStage === 'Rejected') {
    throw new PipelineRuleError('Application is already Rejected.');
  }
  if (currentStage === 'Hired') {
    throw new PipelineRuleError('Cannot reject an application that has already been Hired.');
  }
  return currentStage;
}

export function validateReinstate(
  currentStage: ApplicationStage,
  rejectedFromStage: string | null
): PipelineStage {
  if (currentStage !== 'Rejected') {
    throw new PipelineRuleError(
      `Only Rejected applications can be reinstated (current stage is ${currentStage}).`
    );
  }
  if (
    !rejectedFromStage ||
    !PIPELINE_STAGES.includes(rejectedFromStage as PipelineStage)
  ) {
    throw new PipelineRuleError(
      'Cannot reinstate application because its previous stage is missing or invalid.',
      500
    );
  }
  return rejectedFromStage as PipelineStage;
}
