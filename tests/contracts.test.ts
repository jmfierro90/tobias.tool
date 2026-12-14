import { describe, expect, it } from 'vitest';
import { ScenePlan, Storyboard } from '../packages/contracts/src/index.js';
import {
  parseDirectedStoryboard,
  planStoryboardTiming,
  strictChatGPTSchema,
} from '../packages/ai-engine/src/index.js';
describe('scene contracts', () => {
  it('rejects arbitrary action types', () =>
    expect(() =>
      ScenePlan.parse({
        id: 'bad',
        title: 'Bad',
        description: '',
        startUrl: '/',
        rationale: '',
        visualImpact: 5,
        durationMs: 2000,
        expectedOutcome: '',
        actions: [{ type: 'evaluate', code: 'alert(1)' }],
      }),
    ).toThrow());
  it('accepts a bounded storyboard', () =>
    expect(
      Storyboard.parse({
        creativeConcept: 'x',
        objective: 'x',
        targetAudience: 'x',
        targetDurationSeconds: 30,
        scenes: [
          {
            id: 'overview',
            title: 'Overview',
            description: 'x',
            startUrl: '/',
            rationale: 'x',
            visualImpact: 5,
            durationMs: 2000,
            expectedOutcome: 'x',
            actions: [{ type: 'hold', durationMs: 1000 }],
          },
        ],
      }).scenes,
    ).toHaveLength(1));
  it('rejects static holds longer than three seconds', () =>
    expect(() =>
      Storyboard.parse({
        creativeConcept: 'x',
        objective: 'x',
        targetAudience: 'x',
        targetDurationSeconds: 8,
        scenes: [
          {
            id: 'overview',
            title: 'Overview',
            description: 'x',
            startUrl: '/',
            rationale: 'x',
            visualImpact: 5,
            durationMs: 8000,
            expectedOutcome: 'x',
            actions: [{ type: 'hold', durationMs: 7000 }],
          },
        ],
      }),
    ).toThrow());
  it('accepts user-edited direction while preserving bounded executable actions', () => {
    const edited = Storyboard.parse({
      creativeConcept: 'Enfoque actualizado',
      objective: 'Mostrar el flujo principal',
      targetAudience: 'Equipos de producto',
      targetDurationSeconds: 18,
      scenes: [
        {
          id: 'overview',
          title: 'Inicio editado',
          description: 'Descripción editada',
          startUrl: '/',
          rationale: 'x',
          visualImpact: 5,
          durationMs: 7000,
          expectedOutcome: 'x',
          actions: [{ type: 'hold', durationMs: 1000 }],
        },
      ],
    });
    expect(edited.scenes[0]).toMatchObject({ title: 'Inicio editado', durationMs: 7000 });
    expect(edited.scenes[0]?.actions[0]?.type).toBe('hold');
  });
});
describe('storyboard timing planner', () => {
  it('repairs an oversized model scene instead of exposing a Zod error', () => {
    const storyboard = parseDirectedStoryboard({
      creativeConcept: 'x',
      objective: 'x',
      targetAudience: 'x',
      targetDurationSeconds: 35,
      scenes: [
        {
          id: 'flow',
          title: 'Flow',
          description: 'x',
          startUrl: '/',
          rationale: 'x',
          visualImpact: 8,
          durationMs: 45_000,
          expectedOutcome: 'x',
          actions: [{ type: 'hold', durationMs: 8_000 }],
        },
      ],
    });
    expect(storyboard.scenes[0]).toMatchObject({ durationMs: 30_000 });
    expect(storyboard.scenes[0]?.actions[0]).toEqual({ type: 'hold', durationMs: 3_000 });
  });
  it('enforces the guide result time and exposes an honest timing summary', () => {
    const source = Storyboard.parse({
      creativeConcept: 'x',
      objective: 'x',
      targetAudience: 'x',
      targetDurationSeconds: 10,
      scenes: [
        {
          id: 'flow',
          title: 'Flow',
          description: 'x',
          startUrl: '/flow',
          rationale: 'x',
          visualImpact: 8,
          durationMs: 2000,
          expectedOutcome: 'x',
          actions: [
            { type: 'click', locator: { strategy: 'text', value: 'Abrir' } },
            { type: 'hold', durationMs: 500 },
          ],
        },
      ],
    });
    const planned = planStoryboardTiming(source, 10, {
      version: 1,
      objective: 'x',
      highlights: [
        {
          id: 'flow',
          title: 'Flow',
          route: '/flow',
          priority: 10,
          show: ['resultado'],
          minimumVisibleMs: 2500,
        },
      ],
      avoid: [],
    });
    expect(planned.scenes[0]?.actions.at(-1)).toEqual({ type: 'hold', durationMs: 2000 });
    expect(planned.timing).toMatchObject({
      requestedDurationSeconds: 10,
      plannedDurationSeconds: 10,
    });
    expect(planned.scenes.reduce((total, scene) => total + scene.durationMs, 0)).toBe(10_000);
  });
  it('extends automatic duration instead of deleting guide-backed scenes', () => {
    const scene = (id: string, route: string) => ({
      id,
      title: id,
      description: 'x',
      startUrl: route,
      rationale: 'x',
      visualImpact: 8,
      durationMs: 20_000,
      expectedOutcome: 'x',
      actions: [{ type: 'hold' as const, durationMs: 3000 }],
    });
    const planned = planStoryboardTiming(
      Storyboard.parse({
        creativeConcept: 'x',
        objective: 'x',
        targetAudience: 'x',
        targetDurationSeconds: 30,
        scenes: [scene('intro', '/'), scene('projects', '/projects'), scene('return', '/')],
      }),
      30,
      {
        version: 1,
        objective: 'x',
        highlights: [
          {
            id: 'intro',
            title: 'Intro',
            route: '/',
            priority: 10,
            show: ['intro'],
            minimumVisibleMs: 6500,
          },
          {
            id: 'projects',
            title: 'Projects',
            route: '/projects',
            priority: 10,
            show: ['projects'],
            minimumVisibleMs: 7000,
          },
        ],
        avoid: [],
      },
    );
    expect(planned.scenes).toHaveLength(3);
    expect(planned.targetDurationSeconds).toBeGreaterThan(30);
    expect(planned.timing?.warnings.join(' ')).not.toContain('Se quitó');
  });
});
describe('ChatGPT storyboard schema', () =>
  it('uses the strict schema subset accepted by plan sharing', () => {
    const schema = JSON.stringify(
      strictChatGPTSchema({
        type: 'object',
        properties: {
          required: { type: 'string' },
          optional: { type: 'string' },
          choice: { oneOf: [{ const: 'a' }, { const: 'b' }] },
        },
        required: ['required', 'choice'],
      }),
    );
    expect(schema).not.toContain('oneOf');
    expect(schema).not.toContain('optional');
    expect(schema).not.toContain('"const"');
    expect(schema).toContain('anyOf');
  }));
