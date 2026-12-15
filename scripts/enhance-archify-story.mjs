import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

// 给 Archify 原生 Stage 增加手动翻页和完整说明；不修改 Archify 安装包。
const [htmlArg,briefArg]=process.argv.slice(2);
if(!htmlArg||!briefArg)throw Error('Usage: node scripts/enhance-archify-story.mjs <story.html> <brief.json>');
const htmlPath=resolve(htmlArg),briefPath=resolve(briefArg);
assert.notEqual(htmlPath,briefPath);
let html=readFileSync(htmlPath,'utf8');
if(html.includes('id="deployment-step-controls"'))throw Error('Story already enhanced; rebuild the native Stage first.');
const brief=JSON.parse(readFileSync(briefPath,'utf8'));
const match=html.match(/<script type="application\/json" id="story-stage-meta">([\s\S]*?)<\/script>/);
assert.ok(match,'Missing native Archify Stage metadata');
const meta=JSON.parse(match[1]);
const points=brief.scenes.flatMap(scene=>scene.points);
assert.equal(meta.steps.length,points.length+2,'Story and guide step counts differ');
const selections=brief.scenes.flatMap(scene=>scene.points.map(point=>({view:scene.view,nodes:point.focus||[point.anchor]})));
const notes=[{text:brief.intro,view:brief.scenes[0].view,nodes:[]},...points.map((point,i)=>({text:point.text,guide:point.guide,...selections[i]})),{text:brief.outro,view:brief.scenes.at(-1).view,nodes:[]}];
let firstStep=1;
const chapters=brief.scenes.map(scene=>{const chapter={title:scene.title,first:firstStep,last:firstStep+scene.points.length-1};firstStep+=scene.points.length;return chapter;});
const addon=String.raw`<style id="deployment-step-controls">
.deployment-help{padding:18px;border:1px solid var(--border);border-radius:14px;background:var(--surface);color:var(--ink)}
.deployment-help p{margin:8px 0 0;line-height:1.8;font-size:14px;white-space:pre-wrap}.deployment-help h2{font-size:18px;margin:0}.deployment-step-count{font-size:13px;color:var(--muted)}
.deployment-chapters{display:flex;flex-wrap:wrap;gap:8px}.deployment-chapters button{border-radius:999px;padding:9px 14px}.deployment-chapters button[aria-current=step]{border-color:var(--accent);color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.deployment-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px}.deployment-fact{padding:12px 14px;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
.deployment-fact h3{margin:0;font-size:13px;color:var(--accent)}.deployment-fact p{font-size:13px;margin-top:6px}.deployment-fact[data-kind=exception]{border-left:3px solid #db7846}.deployment-fact[data-kind=check]{border-left:3px solid #16a382}
@media(max-width:680px){.deployment-facts{grid-template-columns:1fr}.deployment-help{padding:12px}}
.deployment-focus-key{margin:0;color:var(--muted);font-size:13px;line-height:1.7}
[data-deployment-walkthrough] [data-deployment-node=active]>rect:not(.c-mask){fill:#d1fae5!important;stroke:#047857!important;stroke-width:3!important}
[data-deployment-walkthrough] [data-deployment-node=active]>text{fill:#064e3b!important;font-weight:700!important}
[data-deployment-walkthrough] [data-deployment-node=active]{opacity:1!important;filter:drop-shadow(0 0 5px #10b98188)}
[data-deployment-walkthrough] [data-deployment-node=muted]{opacity:.25!important}
[data-deployment-walkthrough] path[data-deployment-edge=active]{stroke:#d97706!important;stroke-width:3!important}
[data-deployment-walkthrough] [data-deployment-edge=muted]{opacity:.18!important}
[data-deployment-manual] .view-stage{opacity:0!important;animation:none!important;pointer-events:none}
[data-deployment-manual] .view-stage[data-deployment-view=active]{opacity:1!important;pointer-events:auto}
[data-deployment-manual] [id^=camera-]{animation:none!important}
[data-deployment-manual] [data-animate]{animation:none!important;stroke-dasharray:none!important;stroke-dashoffset:0!important}
[data-deployment-manual] [data-node-id]{animation:none!important}
</style><script id="deployment-step-notes" type="application/json">`+JSON.stringify({notes,chapters}).replaceAll('<','\u003c')+String.raw`</script><script>
(()=>{
 const api=window.ArchifyStoryStage;if(!api)throw Error('Archify Stage API missing');
 const {notes,chapters}=JSON.parse(document.getElementById('deployment-step-notes').textContent);
 const controls=document.querySelector('.controls'),range=document.getElementById('stage-range');
 const previous=document.createElement('button'),next=document.createElement('button'),count=document.createElement('span');
 previous.id='deployment-previous';previous.type='button';previous.textContent='上一步';
 next.id='deployment-next';next.type='button';next.textContent='下一步';
 count.id='deployment-step-count';count.className='deployment-step-count';count.setAttribute('aria-live','polite');
 controls.prepend(previous,next,count);
 const detail=document.createElement('section');detail.className='deployment-help';detail.setAttribute('aria-live','polite');
 const title=document.createElement('h2'),body=document.createElement('p'),facts=document.createElement('div');facts.className='deployment-facts';detail.append(title,body,facts);controls.after(detail);
 const key=document.createElement('p');key.className='deployment-focus-key';key.textContent='绿色为当前讲解节点，橙色为相关路径，其余部分淡化；同一阶段保持完整图面。';detail.before(key);
 const navigation=document.createElement('nav');navigation.className='deployment-chapters';navigation.setAttribute('aria-label','部署阶段');controls.before(navigation);
 const chapterButtons=chapters.map(chapter=>{const button=document.createElement('button');button.type='button';button.textContent=chapter.title;button.addEventListener('click',()=>jump(chapter.first));navigation.append(button);return button;});
 const index=()=>{const state=api.state();let active=0;state.steps.forEach((step,i)=>{if(state.time>=step.at-0.05)active=i});return active;};
 const locked=()=>document.getElementById('stage-play').disabled;
 const stage=document.querySelector('svg[data-story-switchable]');
 if(!stage)throw Error('Switchable Archify Stage SVG missing');
 stage.setAttribute('data-deployment-walkthrough','');
 const views=[...stage.querySelectorAll('.view-stage')];
 const marker=document.createElementNS('http://www.w3.org/2000/svg','marker');
 marker.id='deployment-highlight-arrow';marker.setAttribute('viewBox','0 0 10 10');marker.setAttribute('refX','9');marker.setAttribute('refY','5');marker.setAttribute('markerWidth','7');marker.setAttribute('markerHeight','7');marker.setAttribute('orient','auto-start-reverse');
 const arrow=document.createElementNS('http://www.w3.org/2000/svg','path');arrow.setAttribute('d','M 0 0 L 10 5 L 0 10 z');arrow.setAttribute('fill','#d97706');marker.append(arrow);stage.querySelector('defs').append(marker);
 let paintedState='';
 const highlight=(i,playing)=>{
  const exporting=locked(),stateKey=i+':'+playing+':'+exporting;if(stateKey===paintedState)return;paintedState=stateKey;
  stage.toggleAttribute('data-deployment-manual',!playing&&!exporting);
  const note=notes[i],selected=new Set(exporting?[]:note.nodes);
  views.forEach(view=>{
   const active=!exporting&&view.id==='view-'+note.view;view.removeAttribute('data-deployment-view');if(active)view.setAttribute('data-deployment-view','active');
   view.querySelectorAll('[data-node-id]').forEach(node=>{node.removeAttribute('data-deployment-node');if(active&&selected.size)node.setAttribute('data-deployment-node',selected.has(node.dataset.nodeId)?'active':'muted');});
   view.querySelectorAll('[data-edge-from][data-edge-to]').forEach(edge=>{
    if(edge.dataset.deploymentMarker!==undefined){edge.setAttribute('marker-end',edge.dataset.deploymentMarker);delete edge.dataset.deploymentMarker;}
    edge.removeAttribute('data-deployment-edge');
    if(active&&selected.size){const relevant=selected.has(edge.dataset.edgeFrom)||selected.has(edge.dataset.edgeTo);edge.setAttribute('data-deployment-edge',relevant?'active':'muted');
     if(relevant&&edge.hasAttribute('marker-end')){edge.dataset.deploymentMarker=edge.getAttribute('marker-end');edge.setAttribute('marker-end','url(#deployment-highlight-arrow)');}
    }
   });
  });
 };
 let renderedIndex=-1;
 const sync=()=>{
  const state=api.state(),i=index();count.textContent=(i+1)+' / '+state.steps.length;previous.disabled=locked()||i===0;next.disabled=locked()||i===state.steps.length-1;
  highlight(i,state.playing);
  chapterButtons.forEach((button,n)=>{button.disabled=locked();if(i>=chapters[n].first&&i<=chapters[n].last)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');});
  if(renderedIndex===i)return;renderedIndex=i;title.textContent=state.steps[i].title;body.textContent=notes[i].text;facts.replaceChildren();
  for(const [key,label] of [['input','输入 / 前置条件'],['action','这一阶段做什么'],['check','完成条件 / 留存证据'],['exception','分支 / 停止条件']]){
   const text=notes[i].guide?.[key];if(!text)continue;const card=document.createElement('article'),heading=document.createElement('h3'),content=document.createElement('p');card.className='deployment-fact';card.dataset.kind=key;heading.textContent=label;content.textContent=text;card.append(heading,content);facts.append(card);
  }
 };
 const jump=i=>{if(locked())return;const state=api.state();api.pause();api.seek(state.steps[i].at+0.08);sync();};
 const move=delta=>jump(Math.min(api.state().steps.length-1,Math.max(0,index()+delta)));
 previous.addEventListener('click',()=>move(-1));next.addEventListener('click',()=>move(1));
 document.querySelectorAll('.stage-step').forEach(button=>button.addEventListener('click',()=>{api.pause();queueMicrotask(sync)},true));
 range.addEventListener('input',sync);range.addEventListener('change',sync);
 api.pause();api.seek(0);sync();
 new MutationObserver(sync).observe(document.getElementById('stage-play'),{attributes:true,attributeFilter:['disabled']});
 // 原生播放仍可使用；同步说明面板，不改动时间轴或图形数据。
 window.setInterval(sync,250);
})();
</script>`;
assert.ok(html.includes('</body>'));
html=html.replace('</body>',addon+'</body>');
writeFileSync(htmlPath,html);
console.log(JSON.stringify({enhanced:htmlArg,steps:meta.steps.length,startsPaused:true}));
