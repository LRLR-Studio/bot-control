import './no-agy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,symlinkSync,unlinkSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {installGuide} from './guide.mjs'
import {generated} from '../tools/options.mjs'
import {checkLayout} from '../tools/check-layout.mjs'
test('generated docs and schema agree with choices, checker flags unknown fields and invalid values',()=>{
 for(const [url,value] of generated())assert.equal(readFileSync(url,'utf8'),value)
 const bad=checkLayout({look:{thme:'dark'},list:{look:'bad'},usage:{remainingFile:'../x.json'},read:{prompts:42}})
 assert.equal(bad.ok,false);assert.match(bad.issues.join(' '),/did you mean theme/)
 assert.equal(bad.effective.list.look,'compact');assert.equal(bad.effective.read.prompts,'off')
 assert.equal(bad.effective.usage.remainingFile,false)
 assert.equal(checkLayout({look:{botDetails:'tasks'},usage:{view:'timeline'},list:{look:'first'}}).ok,true)
 assert.equal(checkLayout({web:{on:true,devices:['mac1'],usageDetails:true}}).effective.web.usageDetails,true)
 assert.equal(checkLayout({web:{on:true,devices:['mac1']}}).effective.web.usageDetails,false)
 assert.equal(checkLayout({web:{on:true,devices:['mac1'],usageDetails:'yes'}}).ok,false)
})
test('guide and schema use private plain files only once per version and skip links',async t=>{
 const root=mkdtempSync(join(tmpdir(),'guide-')),dir=join(root,'config','bot-control'),name=join(dir,'for-ai.md'),other=join(root,'other')
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 assert.equal(await installGuide(dir,'a'),true)
 const m=statSync(name).mtimeMs
 assert.equal(await installGuide(dir,'a'),true);assert.equal(statSync(name).mtimeMs,m)
 assert.equal(await installGuide(dir,'b'),true);assert.match(readFileSync(name,'utf8'),/managed guide b/)
 unlinkSync(name);writeFileSync(other,'preserve');symlinkSync(other,name)
 assert.equal(await installGuide(dir,'c'),false);assert.equal(readFileSync(other,'utf8'),'preserve')
})
