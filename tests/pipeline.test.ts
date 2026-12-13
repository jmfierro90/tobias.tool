import { describe,expect,it } from 'vitest';
import { PipelineStage } from '../packages/contracts/src/index.js';
import { captureProfile, interactionProfile } from '../packages/capture-engine/src/index.js';
describe('pipeline states',()=>it('rejects unknown persisted stages',()=>expect(()=>PipelineStage.parse('MAKING_MAGIC')).toThrow()));
describe('capture quality profile',()=>it('uses a real-time friendly 16:9 source before 1080p delivery',()=>expect(captureProfile).toEqual({width:1280,height:720,fps:30})));
describe('interaction synchronization',()=>it('bounds navigation and animation settling without fixed post-click delays',()=>{expect(interactionProfile.navigationTimeoutMs).toBeLessThanOrEqual(10_000);expect(interactionProfile.animationSettleTimeoutMs).toBeGreaterThan(1000);expect(interactionProfile.networkSettleTimeoutMs).toBeLessThan(interactionProfile.animationSettleTimeoutMs)}));
