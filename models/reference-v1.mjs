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

// Independent finite happens-before trace model. Not a normative weak-memory specification.
function publicationHB(events){
 // Explicit finite trace, only plain reads/writes and atomic relaxed/acquire loads or relaxed/release stores.
 // Reads-from identities must be supplied by the trace producer; no coherence validation or release sequences.
 if(!Array.isArray(events)||events.length>128)throw Error("event budget");
 const ids=new Map(),last=new Map(),edges=events.map(()=>new Set());
 for(let i=0;i<events.length;i++){
  const e=events[i];if(!e||typeof e.id!=="string"||!e.id||ids.has(e.id)||!Number.isInteger(e.thread)||e.thread<0||e.thread>15||typeof e.loc!=="string"||!e.loc||!["read","write"].includes(e.kind)||!["plain","relaxed","release","acquire"].includes(e.order))throw Error("invalid event");
  if((e.order==="release"&&e.kind!=="write")||(e.order==="acquire"&&e.kind!=="read"))throw Error("invalid order");
  if(e.kind==="write"&&Object.hasOwn(e,"from"))throw Error("write source");
  if(e.kind==="read"&&e.order!=="plain"&&!Object.hasOwn(e,"from"))throw Error("missing reads-from");
  if(last.has(e.thread))edges[last.get(e.thread)].add(i);last.set(e.thread,i);
  if(e.kind==="read"&&e.order!=="plain"&&e.from!==null){
   if(!ids.has(e.from))throw Error("unknown or nonprior reads-from");
   const j=ids.get(e.from),w=events[j];
   if(w.kind!=="write"||w.loc!==e.loc||w.order==="plain")throw Error("invalid reads-from");
   if(w.order==="release"&&e.order==="acquire")edges[j].add(i);
  }
  if(e.order==="plain"&&Object.hasOwn(e,"from"))throw Error("plain reads-from outside slice");
  ids.set(e.id,i);
 }
 const reach=edges.map((_,i)=>{const seen=new Set(),todo=[...edges[i]];while(todo.length){const j=todo.pop();if(seen.has(j))continue;seen.add(j);todo.push(...edges[j]);}return seen});
 const unordered=[];
 for(let i=0;i<events.length;i++)for(let j=i+1;j<events.length;j++){
  const a=events[i],b=events[j];
  if(a.thread!==b.thread&&a.loc===b.loc&&(a.kind==="write"||b.kind==="write")&&(a.order==="plain"||b.order==="plain")&&!reach[i].has(j)&&!reach[j].has(i))unordered.push([a.id,b.id]);
 }
 return {unordered,scope:"explicit finite trace; not coherence or source-level race freedom"};
}
function hbTests(){
 const check=(v,m)=>{if(!v)throw Error(m)},a={id:"data_write",thread:0,loc:"data",kind:"write",order:"plain"},b={id:"publish",thread:0,loc:"flag",kind:"write",order:"release"},c={id:"observe",thread:1,loc:"flag",kind:"read",order:"acquire",from:"publish"},d={id:"data_read",thread:1,loc:"data",kind:"read",order:"plain"};
 check(!publicationHB([a,b,c,d]).unordered.length,"release acquire publication");
 check(publicationHB([a,b,{...c,order:"relaxed"},d]).unordered.length===1,"relaxed read no synchronization");
 check(publicationHB([a,b,{...c,from:null},d]).unordered.length===1,"initial read no synchronization");
 check(publicationHB([a,{...b,order:"relaxed"},c,d]).unordered.length===1,"relaxed write no synchronization");
 check(!publicationHB([a,{...d,thread:0}]).unordered.length,"same thread");
 let rejected=0;for(const t of [[a,b,{...c,from:"absent"},d],[a,b,{...c,loc:"other"},d],[a,b,{...c,id:"publish"},d],[a,{...b,order:"acquire"}],[a,b,{...c,from:"data_write"}]])try{publicationHB(t)}catch{rejected++}check(rejected===5,"invalid traces");
 return 10;
}
console.log(JSON.stringify({cases:hbTests(),evidence:'finite_host_model_only'}));
