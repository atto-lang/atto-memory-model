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

// Abstract TSO-like machine, not normative Atto acquire/release or hardware certification.
function tsoOutcomes(threads,budget=10000){
 if(!Array.isArray(threads)||threads.length!==2||threads.some(t=>!Array.isArray(t)||t.length>5)||!Number.isInteger(budget)||budget<1||budget>100000)throw Error("bounds");
 const regs=new Set();
 for(const t of threads)for(const op of t){
  if(!op||!["load","store","fence"].includes(op.kind))throw Error("op");
  if(op.kind==="fence")continue;
  if(!["x","y"].includes(op.loc))throw Error("location");
  if(op.kind==="store"&&![0,1].includes(op.value))throw Error("value");
  if(op.kind==="load"){if(typeof op.reg!=="string"||! /^[a-z][a-z0-9]{0,15}$/.test(op.reg)||regs.has(op.reg))throw Error("register");regs.add(op.reg)}
 }
 const names=[...regs].sort(),start={pc:[0,0],mem:[0,0],buf:[[],[]],read:names.map(()=>null)};
 const queue=[start],seen=new Set([JSON.stringify(start)]),outcomes=new Set();
 for(let i=0;i<queue.length;i++){
  const s=queue[i];
  if(s.pc.every((p,j)=>p===threads[j].length)&&s.buf.every(b=>!b.length)){outcomes.add(JSON.stringify(s.read));continue}
  const next=[];
  for(let j=0;j<2;j++){
   const clone=()=>JSON.parse(JSON.stringify(s));
   if(s.buf[j].length){const n=clone(),[loc,v]=n.buf[j].shift();n.mem[loc]=v;next.push(n)}
   if(s.pc[j]===threads[j].length)continue;
   const op=threads[j][s.pc[j]];if(op.kind==="fence"&&s.buf[j].length)continue;
   const n=clone();n.pc[j]++;
   if(op.kind==="store")n.buf[j].push([op.loc==="x"?0:1,op.value]);
   if(op.kind==="load"){const loc=op.loc==="x"?0:1;const forwarding=[...s.buf[j]].reverse().find(b=>b[0]===loc);n.read[names.indexOf(op.reg)]=forwarding?forwarding[1]:s.mem[loc]}
   next.push(n);
  }
  for(const n of next){const k=JSON.stringify(n);if(!seen.has(k)){if(seen.size===budget)return {status:"unknown",states:seen.size,outcomes:[...outcomes].sort()};seen.add(k);queue.push(n)}}
 }
 return {status:"exhausted",states:seen.size,outcomes:[...outcomes].sort()};
}
function tsoTests(){
 const check=(x,m)=>{if(!x)throw Error(m)},s=(loc,value)=>({kind:"store",loc,value}),l=(loc,reg)=>({kind:"load",loc,reg}),f={kind:"fence"};
 let r=tsoOutcomes([[s("x",1),l("y","a")],[s("y",1),l("x","b")]]);
 check(r.status==="exhausted"&&JSON.stringify(r.outcomes)===JSON.stringify(["[0,0]","[0,1]","[1,0]","[1,1]"]),"buffered store/load");
 r=tsoOutcomes([[s("x",1),f,l("y","a")],[s("y",1),f,l("x","b")]]);
 check(r.status==="exhausted"&&!r.outcomes.includes("[0,0]")&&r.outcomes.length===3,"two fences");
 r=tsoOutcomes([[s("x",1),s("x",0),l("x","a")],[]]);check(JSON.stringify(r.outcomes)==='["[0]"]',"newest store forwards");
 r=tsoOutcomes([[s("x",1),s("y",1)],[l("y","a"),l("x","b")]]);check(!r.outcomes.includes("[1,0]"),"FIFO publication");
 check(tsoOutcomes([[s("x",1)],[]],1).status==="unknown","budget");
 let reject=0;for(const t of [[[l("x","a")],[l("y","a")]],[[l("z","b")],[]],[[s("x",2)],[]]])try{tsoOutcomes(t)}catch{reject++}check(reject===3,"invalid programs");
 return 8;
}
console.log(JSON.stringify({cases:tsoTests(),evidence:'finite_host_model_only'}));

// Compare independently enumerated SC and TSO-like operational models for
// all two-thread programs of length <=2 over two locations and binary values.
// A fence after every store drains that thread before its next operation.
function exhaustiveMemoryTests(){
 const check=(ok,m)=>{if(!ok)throw Error(m)};
 const alphabet=[{kind:"store",loc:"x",value:0},{kind:"store",loc:"x",value:1},{kind:"store",loc:"y",value:0},{kind:"store",loc:"y",value:1},{kind:"load",loc:"x"},{kind:"load",loc:"y"}];
 const programs=[[],...alphabet.map(a=>[a]),...alphabet.flatMap(a=>alphabet.map(b=>[a,b]))];
 const regs=(p,t)=>p.map((op,i)=>op.kind==="load"?{...op,reg:t+i}:{...op});
 let pairs=0;
 for(const a of programs)for(const b of programs){
  const p=[regs(a,"a"),regs(b,"b")],sc=scOutcomes(p),tso=tsoOutcomes(p);
  check(tso.status==="exhausted","TSO exploration incomplete");
  check(sc.outcomes.every(o=>tso.outcomes.includes(o)),"SC not included in TSO");
  const fenced=p.map(t=>t.flatMap(op=>op.kind==="store"?[op,{kind:"fence"}]:[op]));
  const ft=tsoOutcomes(fenced);
  check(ft.status==="exhausted","fenced exploration incomplete");
  check(JSON.stringify(ft.outcomes)===JSON.stringify(sc.outcomes),"fenced model differs from SC");
  pairs++;
 }
 return pairs;
}
console.log(JSON.stringify({memory_program_pairs:exhaustiveMemoryTests(),evidence:"finite_host_model_only"}));
