// Two-thread, zero-initialized, atomic scalar SC interleaving only; no acquire/release, relaxed memory or hardware mapping claim. Complementary to atto-source.llvm#427 and legacy LLVM #596.
// Run with Node.js: node models/reference-v1.mjs
function scOutcomes(threads){
 // Explicit single shared memory, zero initialized; only atomic scalar loads/stores.
 if(!Array.isArray(threads)||threads.length!==2||threads.some(t=>!Array.isArray(t)||t.length>5))throw Error("thread bound");
 const regs=new Set();for(let i=0;i<2;i++)for(const op of threads[i]){
  if(!op||!["load","store"].includes(op.kind)||!["x","y"].includes(op.loc))throw Error("operation");
  if(op.kind==="store"&&!([0,1].includes(op.value)))throw Error("value");
  if(op.kind==="load"){if(typeof op.reg!=="string"||!op.reg||regs.has(op.reg))throw Error("register");regs.add(op.reg);}
 }
 const results=new Set();let executions=0;
 function walk(pc,mem,read){
  if(pc.every((n,i)=>n===threads[i].length)){results.add(JSON.stringify([...regs].sort().map(r=>read[r])));executions++;return;}
  for(let i=0;i<2;i++)if(pc[i]<threads[i].length){
   const op=threads[i][pc[i]],next=pc.slice();next[i]++;
   if(op.kind==="store")walk(next,{...mem,[op.loc]:op.value},read);
   else walk(next,mem,{...read,[op.reg]:mem[op.loc]});
  }
 }
 walk([0,0],{x:0,y:0},Object.create(null));return {outcomes:[...results].sort(),executions};
}
function memoryTest(){
 const check=(p,m)=>{if(!p)throw Error(m)},s=(loc,value)=>({kind:"store",loc,value}),l=(loc,reg)=>({kind:"load",loc,reg});
 let r=scOutcomes([[s("x",1),l("y","a")],[s("y",1),l("x","b")]]);
 check(r.executions===6,"six store-buffer interleavings");check(JSON.stringify(r.outcomes)===JSON.stringify(["[0,1]","[1,0]","[1,1]"]),"SC forbids both zero");
 r=scOutcomes([[s("x",1),s("y",1)],[l("y","a"),l("x","b")]]);
 check(r.executions===6,"six publication interleavings");check(!r.outcomes.includes("[1,0]")&&r.outcomes.includes("[1,1]")&&r.outcomes.includes("[0,0]"),"publication SC");
 r=scOutcomes([[],[]]);check(r.executions===1&&r.outcomes[0]==="[]","empty execution");
 let rejects=0;for(const t of [[[l("x","a")],[l("y","a")]],[[s("z",1)],[]],[[s("x",2)],[]]])try{scOutcomes(t)}catch{rejects++}check(rejects===3,"invalid litmus");
 return 8;
}
console.log(JSON.stringify({cases:memoryTest(),evidence:'finite_host_model_only'}));
