import { z } from 'zod';

export const Locator = z.object({
  strategy: z.enum(['role', 'text', 'label', 'testId', 'css']),
  value: z.string().min(1),
  name: z.string().optional(),
});
export const SceneAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('click'), locator: Locator }),
  z.object({ type: z.literal('hover'), locator: Locator }),
  z.object({ type: z.literal('fill'), locator: Locator, value: z.string() }),
  z.object({
    type: z.literal('waitForVisible'),
    locator: Locator,
    timeoutMs: z.number().int().positive().max(30_000).default(10_000),
  }),
  z.object({ type: z.literal('hold'), durationMs: z.number().int().min(100).max(3_000) }),
]);
export const ScenePlan = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  description: z.string(),
  startUrl: z.string(),
  rationale: z.string(),
  visualImpact: z.number().min(0).max(10),
  actions: z.array(SceneAction).max(20),
  expectedOutcome: z.string(),
  durationMs: z.number().int().min(1000).max(30_000),
});
export const Storyboard = z.object({
  creativeConcept: z.string(),
  objective: z.string(),
  targetAudience: z.string(),
  targetDurationSeconds: z.number().positive(),
  scenes: z.array(ScenePlan).min(1).max(8),
  timing: z
    .object({
      requestedDurationSeconds: z.number().positive(),
      plannedDurationSeconds: z.number().positive(),
      minimumDurationSeconds: z.number().positive(),
      adjusted: z.boolean(),
      warnings: z.array(z.string()),
    })
    .optional(),
});
export const ShowcaseGuide = z.object({
  version: z.literal(1),
  product: z
    .object({
      name: z.string().min(1).max(120),
      audience: z.array(z.string().min(1).max(160)).max(8).default([]),
    })
    .optional(),
  objective: z.string().min(1).max(1000),
  highlights: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9-]+$/),
        title: z.string().min(1).max(120),
        route: z.string().startsWith('/'),
        priority: z.number().int().min(1).max(10),
        show: z.array(z.string().min(1).max(300)).min(1).max(8),
        minimumVisibleMs: z.number().int().min(500).max(10_000).default(1500),
      }),
    )
    .min(1)
    .max(12),
  avoid: z.array(z.string().min(1).max(300)).max(12).default([]),
});
export const ProductProfile = z.object({
  productName: z.string(),
  description: z.string(),
  audience: z.array(z.string()),
  technologies: z.array(z.string()),
  implementedFeatures: z.array(
    z.object({
      name: z.string(),
      evidence: z.array(z.string()),
      confidence: z.number().min(0).max(1),
    }),
  ),
  limitations: z.array(z.string()),
  analyzedFiles: z.number().int().nonnegative(),
  sourceEvidence: z.array(z.object({ file: z.string(), excerpt: z.string().max(3000) })).max(16),
});
export const InteractiveElement = z.object({
  route: z.string().startsWith('/'),
  tag: z.string(),
  text: z.string(),
  role: z.string().nullable(),
  testId: z.string().nullable(),
  href: z.string().nullable(),
});
export const ApplicationMap = z.object({
  url: z.string().url(),
  title: z.string(),
  routes: z.array(z.string()),
  inspectedRoutes: z.array(z.string().startsWith('/')),
  elements: z.array(InteractiveElement),
  screenshot: z.string(),
  warnings: z.array(z.string()),
});
export const PipelineStage = z.enum([
  'IDLE',
  'VALIDATING_INPUT',
  'ANALYZING_REPOSITORY',
  'EXPLORING_APPLICATION',
  'GENERATING_STORYBOARD',
  'AWAITING_APPROVAL',
  'PREPARING_SCENES',
  'CAPTURING',
  'REVIEWING_FOOTAGE',
  'EDITING',
  'RENDERING',
  'VALIDATING_OUTPUT',
  'COMPLETED',
  'PARTIALLY_COMPLETED',
  'FAILED',
  'CANCELLED',
]);
export type ScenePlan = z.infer<typeof ScenePlan>;
export type Storyboard = z.infer<typeof Storyboard>;
export type ShowcaseGuide = z.infer<typeof ShowcaseGuide>;
export type ProductProfile = z.infer<typeof ProductProfile>;
export type ApplicationMap = z.infer<typeof ApplicationMap>;
export type PipelineStage = z.infer<typeof PipelineStage>;
