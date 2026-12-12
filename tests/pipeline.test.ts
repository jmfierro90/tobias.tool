import { describe,expect,it } from 'vitest';
import { PipelineStage } from '../packages/contracts/src/index.js';
describe('pipeline states',()=>it('rejects unknown persisted stages',()=>expect(()=>PipelineStage.parse('MAKING_MAGIC')).toThrow()));
