import { readFileSync } from 'node:fs';
import { describe,expect,it } from 'vitest';
import { PipelineStage } from '../packages/contracts/src/index.js';
import { captureProfile, interactionProfile } from '../packages/capture-engine/src/index.js';
describe('pipeline states',()=>it('rejects unknown persisted stages',()=>expect(()=>PipelineStage.parse('MAKING_MAGIC')).toThrow()));
describe('capture quality profile',()=>it('uses a real-time friendly 16:9 source before 1080p delivery',()=>expect(captureProfile).toEqual({width:1280,height:720,fps:30})));
describe('interaction synchronization',()=>it('bounds navigation and animation settling without fixed post-click delays',()=>{expect(interactionProfile.navigationTimeoutMs).toBeLessThanOrEqual(10_000);expect(interactionProfile.animationSettleTimeoutMs).toBeGreaterThan(1000);expect(interactionProfile.networkSettleTimeoutMs).toBeLessThan(interactionProfile.animationSettleTimeoutMs)}));
describe('application branding',()=>it('uses the header logo for web and generated Windows icons',()=>{const icon='build/tobias.ico';const html=readFileSync('apps/studio/index.html','utf8');const manifest=readFileSync('apps/studio/public/manifest.webmanifest','utf8');const pkg=JSON.parse(readFileSync('package.json','utf8'));expect(html).toContain('/assets/tobias-avatar-logo.png');expect(manifest).toContain('/assets/tobias-avatar-logo.png');expect(readFileSync(icon).byteLength).toBeGreaterThan(0);expect(pkg.build.win.icon).toBe(icon);expect(pkg.build.nsis.installerIcon).toBe(icon);expect(pkg.build.nsis.uninstallerIcon).toBe(icon)}));
