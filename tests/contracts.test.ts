import { describe,expect,it } from 'vitest';
import { ScenePlan, Storyboard } from '../packages/contracts/src/index.js';
import { strictChatGPTSchema } from '../packages/ai-engine/src/index.js';
describe('scene contracts',()=>{
  it('rejects arbitrary action types',()=>expect(()=>ScenePlan.parse({id:'bad',title:'Bad',description:'',startUrl:'/',rationale:'',visualImpact:5,durationMs:2000,expectedOutcome:'',actions:[{type:'evaluate',code:'alert(1)'}]})).toThrow());
  it('accepts a bounded storyboard',()=>expect(Storyboard.parse({creativeConcept:'x',objective:'x',targetAudience:'x',targetDurationSeconds:30,scenes:[{id:'overview',title:'Overview',description:'x',startUrl:'/',rationale:'x',visualImpact:5,durationMs:2000,expectedOutcome:'x',actions:[{type:'hold',durationMs:1000}]}]}).scenes).toHaveLength(1));
});
describe('ChatGPT storyboard schema',()=>it('uses the strict schema subset accepted by plan sharing',()=>{const schema=JSON.stringify(strictChatGPTSchema({type:'object',properties:{required:{type:'string'},optional:{type:'string'},choice:{oneOf:[{const:'a'},{const:'b'}]}},required:['required','choice']}));expect(schema).not.toContain('oneOf');expect(schema).not.toContain('optional');expect(schema).not.toContain('"const"');expect(schema).toContain('anyOf')}));
