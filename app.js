"use strict";
(() => {
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;")
    .replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const pad = n => String(n).padStart(2,"0");
  const main = $("#main");
  const names = ["Python internals","Advanced Python","Concurrency & performance","Production Python","PulseFlow project"];
  const syllabus = [
    "Execution model|CPython architecture|Stack and heap|Reference counting|Garbage collection|Global interpreter lock|Free-threaded Python|Mutability and identity|Shallow and deep copying|Object lifecycle|Python bytecode|Memory management",
    "Decorators|Generators and iterators|Closures|Context managers|Descriptors|Metaclasses|Abstract base classes|Dataclasses|Type hints|Generics|Protocols|Dependency injection|Functional programming",
    "Multithreading|Multiprocessing|AsyncIO|Event loops|Coroutines|Thread and process pools|Race conditions|Deadlocks|Synchronization primitives|Memory profiling|CPU profiling|Vectorization|Cython and Numba",
    "Virtual environments|pip and uv|pyproject.toml|Package development|Logging|Exception handling|Configuration management|Pydantic|Pytest|Mocking|Ruff|Static type checking|Dependency management",
    "PulseFlow reference implementation"
  ];
  const terms = [
    "lexing parsing AST PVM compilation|PyObject PyVarObject pymalloc arenas pools blocks|frames co_varnames interning|sys.getrefcount immortal deferred|GC weakref cycles finalizers thresholds|GIL switching extensions|PEP 703 locks biased|immutable hashing equality|copy deepcopy memo|__new__ __init__ __del__ slots|dis specialization adaptive tier|RSS tracemalloc freeze fragmentation",
    "wraps ParamSpec|yield from send throw close|cell nonlocal late binding|ExitStack AsyncExitStack enter exit|MRO property __get__ __set__ __set_name__|type prepare init_subclass|ABC register virtual|slots frozen attrs NamedTuple|Annotated Self Literal Never TypeAlias|variance PEP 695 TypeVarTuple|structural runtime_checkable|DI factories|functools itertools",
    "threading daemon local contextvars|fork spawn forkserver shared_memory pickle|Future TaskGroup cancellation shield|selectors epoll kqueue uvloop to_thread|async generators await|futures executor backpressure|atomicity|faulthandler starvation livelock|Lock RLock semaphore Event Condition|tracemalloc memray objgraph|cProfile py-spy scalene flame graphs|NumPy strides broadcasting|nogil njit Rust PyO3",
    "venv prefix path|lockfiles sync Docker|PEP 517 518 621 hatchling setuptools maturin|wheels sdists entry points semver|structlog contextvars JSON|ExceptionGroup except chaining|pydantic-settings secrets|validators strict unions|fixtures parametrization pytest-asyncio|autospec monkeypatch fakes|lint formatting pre-commit|mypy pyright pyi|CVE Renovate Dependabot",
    "pipeline queue backpressure breaker dead letter DLQ retry jitter shutdown SIGINT profiling chaos"
  ];
  const topics = syllabus.flatMap((list,i) => list.split("|").map((title,j)=>({
    id:`m${i+1}-${j+1}`, mod:i+1, title, keywords:terms[i].split("|")[j]
  })));
  const labs = [
    ["memory","Reference counting & cyclic GC","Track two lists as they acquire aliases, survive a collection and become unreachable."],
    ["lookup","Descriptor & MRO lookup","Change the class hierarchy and instance state, then follow one read of account.limit."],
    ["schedule","Event loop vs. threads","Compare two jobs on two cores. Each job needs three ticks of CPU work and two ticks of I/O."],
    ["pipeline","PulseFlow architecture","Select a stage to inspect its Python excerpt and failure policy. Solid paths carry records. Dashed paths handle failures."]
  ];
  const tiers = [
    "Core mental model",
    "Under the hood",
    "Worked example & walkthrough",
    "Common pitfalls & trade-offs",
    "Key takeaways & checkpoints",
    "Practice exercises",
    "Multiple-choice questions"
  ];
  const mod5Tiers = [
    "Architecture explorer",
    "Runtime & failure model",
    "Source, setup & tests",
    "Performance playbook",
    "Key takeaways & checkpoints",
    "Practice exercises",
    "Multiple-choice questions"
  ];
  function read(key,fallback){
    try{return JSON.parse(localStorage.getItem("pyguide."+key)) ?? fallback}
    catch{return fallback}
  }
  function save(key,value){
    try{localStorage.setItem("pyguide."+key,JSON.stringify(value))}
    catch{$("#storage").textContent="Session only · storage unavailable"}
  }
  const saved=read("completed",[]);
  const done=new Set(topics.filter(t=>Array.isArray(saved)&&saved.includes(t.id)).map(t=>t.id));
  function theme(dark){
    document.documentElement.classList.toggle("dark",dark);
    const shape=dark?'<circle cx="12" cy="12" r="4"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4M4 4l3 3m10 10 3 3M4 20l3-3M17 7l3-3"/>':'<path d="M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z"/>';
    $("#theme").innerHTML=`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${shape}</svg>`;
    $("#theme").title=dark?"Use light mode":"Use dark mode";
  }
  theme(read("dark",matchMedia("(prefers-color-scheme: dark)").matches));
  $("#theme").onclick=()=>{const dark=!document.documentElement.classList.contains("dark");theme(dark);save("dark",dark)};
  function drawer(open){
    $("#rail").classList.toggle("open",open);
    $("#menu").setAttribute("aria-expanded",String(open));
  }
  $("#menu").onclick=()=>drawer(!$("#rail").classList.contains("open"));
  function progress(){
    $("#meter").max=topics.length;
    $("#meter").value=done.size;
    $("#count").textContent=`${done.size} / ${topics.length}`;
    for(const t of topics) $(`#nav a[href="#${t.id}"]`).textContent=(done.has(t.id)?"✓ ":"")+t.title;
  }
  $("#nav").innerHTML=`<a href="#labs">Interactive labs</a><h2>Syllabus</h2>`+
    names.map((name,i)=>`<details><summary><span class="number">${pad(i+1)}</span>${esc(name)}</summary>${
      topics.filter(t=>t.mod===i+1).map(t=>`<a href="#${t.id}"></a>`).join("")
    }</details>`).join("")+
    `<h2>Lab shortcuts</h2>`+labs.map(([id,title])=>`<a href="#labs/${id}">${esc(title)}</a>`).join("");
  progress();

  // Classic scripts work under file://. Each data/moduleN.js calls
  // PythonGuide.register(N, [{sections:[blocks,blocks,blocks,blocks,blocks]}]).
  // Lessons follow syllabus order. A block is text or one of the objects in block().
  const pending=new Map();
  window.PythonGuide=Object.freeze({
    register(n,lessons,diagram){
      const group=topics.filter(t=>t.mod===n);
      if(!group.length||!Array.isArray(lessons)||lessons.length!==group.length||
         !lessons.every(l=>Array.isArray(l.sections)&&(l.sections.length===5||l.sections.length===7)&&l.sections.every(s=>Array.isArray(s)&&s.length)))
        throw Error(`Invalid handbook module ${n}`);
      group.forEach((t,i)=>{t.sections=lessons[i].sections;t.body=JSON.stringify(t.sections).toLowerCase()});
      if(n===5 && Array.isArray(diagram) && diagram.length===8){
        stages=diagram;
        all('[data-lab="pipeline"]').forEach(pipeline);
      }
      if(search.value) find();
    }
  });
  function load(n){
    if(pending.has(n))return pending.get(n);
    const task=new Promise(resolve=>{
      const s=document.createElement("script");
      s.src=`data/module${n}.js`;
      s.onload=s.onerror=()=>{pending.delete(n);resolve()};
      document.head.append(s);
    });
    pending.set(n,task);
    return task;
  }
  // Set data-modules="1 2" on the app script to index installed modules at startup.
  const installed=document.querySelector("script[src$='app.js']").dataset.modules||"";
  const search=$("#search"), results=$("#results");
  const index=[...labs.map(([id,title,keywords])=>({id:"labs/"+id,title,keywords})),...topics];
  function score(term,item){
    const title=item.title.toLowerCase();
    if(title.startsWith(term))return 100;
    if(title.includes(term))return 80;
    if((item.keywords+" "+(names[item.mod-1]||"")).toLowerCase().includes(term))return 55;
    if(item.body?.includes(term))return 35;
    let at=-1, skipped=0;
    for(const c of term){
      const next=title.indexOf(c,at+1);
      if(next<0)return 0;
      skipped+=next-at-1;at=next;
    }
    return Math.max(1,30-skipped);
  }
  function find(){
    const q=search.value.trim().toLowerCase().split(/\s+/);
    results.hidden=!q[0];
    if(results.hidden)return;
    const hits=index.map(t=>[t,q.map(w=>score(w,t))]).filter(([,s])=>s.every(Boolean))
      .map(([t,s])=>[t,s.reduce((a,b)=>a+b)]).sort((a,b)=>b[1]-a[1]);
    results.innerHTML=hits.map(([t])=>`<a href="#${t.id}">${esc(t.title)}<small>${t.mod?esc(names[t.mod-1])+(t.sections?"":" · Phase "+(t.mod+1)):"Interactive lab"}</small></a>`).join("")||"No matches. Try a shorter term.";
  }
  search.oninput=search.onfocus=find;
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"){results.hidden=true;drawer(false);if(e.target.closest(".search"))search.blur();return}
    if(e.key==="/"&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.target.matches("input,select,textarea")){
      e.preventDefault();search.focus();search.select();return;
    }
    if(!e.target.closest(".search")||results.hidden)return;
    const links=all("#results a");
    if(e.key==="Enter"&&e.target===search)links[0]?.click();
    if(["ArrowDown","ArrowUp"].includes(e.key)&&links.length){
      e.preventDefault();
      const i=links.indexOf(e.target);
      (i===0&&e.key==="ArrowUp"?search:links[(i+(e.key==="ArrowDown"?1:-1)+links.length)%links.length]).focus();
    }
  });
  document.addEventListener("click",e=>{
    const link=e.target.closest("a");
    if(link||!e.target.closest(".search"))results.hidden=true;
    if(link||!e.target.closest("#rail,#menu"))drawer(false);
    if(link?.hash==="#main"){e.preventDefault();main.focus();return}
    if(link?.hash===location.hash&&link?.hash){e.preventDefault();route()}
  });
  document.addEventListener("focusin",e=>{if(!e.target.closest(".search"))results.hidden=true});

  // Tokenize raw text first. Never parse code or lesson strings as HTML.
  const python="and as assert async await break case class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return True try type while with yield".split(" ");
  function highlight(raw,lang){
    const keys=lang==="bash"?"if then else fi do done for in export set uv pip python pytest".split(" "):lang==="toml"?["true","false"]:python;
    const token=/("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*|\b\d+(?:\.\d+)?\b|[a-zA-Z_]\w*)/g;
    return raw.split(token).map((s,i)=>{
      if(!(i%2))return esc(s);
      const cls=s.startsWith("#")?"com":/^['"]/.test(s)?"str":/^\d/.test(s)?"num":keys.includes(s)?"kw":lang==="toml"||/^[A-Z]/.test(s)?"fn":"";
      return cls?`<span class="${cls}">${esc(s)}</span>`:esc(s);
    }).join("");
  }
  function code(raw,lang="python",caption=lang){
    return `<figure><figcaption>${esc(caption)}<button data-copy>Copy</button></figcaption><pre tabindex="0"><code>${highlight(raw,lang)}</code></pre></figure>`;
  }
  main.addEventListener("click",async e=>{
    const b=e.target.closest("[data-copy]");
    if(!b)return;
    const src=b.closest("figure").querySelector("code");
    try{await navigator.clipboard.writeText(src.textContent);b.textContent="Copied"}
    catch{
      const range=document.createRange();range.selectNodeContents(src);
      getSelection().removeAllRanges();getSelection().addRange(range);
      try{b.textContent=document.execCommand("copy")?"Copied":"Press Ctrl/Cmd+C"}catch{b.textContent="Press Ctrl/Cmd+C"}
    }
    setTimeout(()=>b.textContent="Copy",1800);
  });
  const prose=s=>String(s).split(/(`[^`]+`)/g).map((part,i)=>
    i%2?`<code>${esc(part.slice(1,-1))}</code>`:esc(part).replace(/\*\*([^*\n]+)\*\*/g,"<strong>$1</strong>")
  ).join("");
  const letters=["A","B","C","D"];
  function renderNested(val){
    return [val].flat().map(block).join("");
  }
  function renderExercise(ex,fallbackNum){
    const diff=String(ex.difficulty||"Easy");
    const slug=diff.toLowerCase().replace(/[^a-z]/g,"")||"easy";
    const num=ex.number??fallbackNum;
    const title=ex.title?`: ${ex.title}`:"";
    return `<article class="exercise">
      <div class="exercise-head"><h3>Exercise ${esc(num)}${esc(title)}</h3><span class="badge badge-${slug}">${esc(diff)}</span></div>
      <div class="exercise-body">${renderNested(ex.prompt)}</div>
      ${ex.hint?`<details class="hint"><summary>Hint</summary>${renderNested(ex.hint)}</details>`:""}
      ${ex.solution?`<details class="solution"><summary>Solution &amp; Walkthrough</summary>${renderNested(ex.solution)}</details>`:""}
    </article>`;
  }
  function renderQuiz(items){
    const cards=items.map((q,qi)=>{
      const opts=q.options.map((opt,oi)=>`<button type="button" class="quiz-opt" data-q="${qi}" data-o="${oi}" aria-pressed="false"><span class="opt-key">${letters[oi]||oi+1}</span><span>${prose(opt)}</span></button>`).join("");
      return `<fieldset class="quiz-q" data-answer="${q.answer}">
        <legend><span class="q-num">Q${qi+1}</span> ${prose(q.question)}</legend>
        <div class="quiz-opts">${opts}</div>
        <div class="quiz-feedback" hidden></div>
      </fieldset>`;
    }).join("");
    const keyRows=items.map((q,qi)=>`<li><strong>Q${qi+1}: ${letters[q.answer]||q.answer+1}</strong> — ${prose(q.explanation)}</li>`).join("");
    return `<div class="quiz" data-quiz>
      <div class="quiz-bar"><span class="quiz-score" aria-live="polite">Select an option to check your understanding.</span><button type="button" class="quiz-reset">Reset quiz</button></div>
      ${cards}
      <details class="answer-key"><summary>Answer Key &amp; Explanations</summary><ol class="answer-list">${keyRows}</ol></details>
    </div>`;
  }
  function block(b){
    if(typeof b==="string")return `<p>${prose(b)}</p>`;
    if(b.code!==undefined)return code(b.code,b.lang,b.caption);
    if(b.note)return `<div class="callout">${prose(b.note)}</div>`;
    if(b.takeaway){
      const inner=Array.isArray(b.takeaway)?`<ul>${b.takeaway.map(item=>`<li>${prose(item)}</li>`).join("")}</ul>`:`<p>${prose(b.takeaway)}</p>`;
      return `<div class="takeaway"><div class="takeaway-label">Key takeaway</div>${inner}</div>`;
    }
    if(b.glossary)return `<div class="glossary-box"><div class="glossary-label">Key terms defined</div><dl class="glossary">${b.glossary.map(([term,def])=>`<dt><code>${esc(term)}</code></dt><dd>${prose(def)}</dd>`).join("")}</dl></div>`;
    if(b.list)return `<ul class="guide-list">${b.list.map(item=>`<li>${prose(item)}</li>`).join("")}</ul>`;
    if(b.steps)return `<ol class="guide-steps">${b.steps.map(item=>`<li>${prose(item)}</li>`).join("")}</ol>`;
    if(b.exercise)return renderExercise(b.exercise,b.exercise.number??"");
    if(b.quiz)return renderQuiz(b.quiz);
    if(b.heading)return `<h3>${esc(b.heading)}</h3>`;
    if(b.question)return `<details><summary>${esc(b.question)}</summary>${renderNested(b.answer)}</details>`;
    if(b.lab&&labs.some(([id])=>id===b.lab))return `<div data-lab="${b.lab}"></div>`;
    if(b.table)return `<div class="scroll"><table>${b.table.map((row,i)=>{
      const tag=i?"td":"th";return `<tr>${row.map(v=>`<${tag}>${prose(v)}</${tag}>`).join("")}</tr>`
    }).join("")}</table></div>`;
    throw Error("Unsupported content block");
  }
  main.addEventListener("click",e=>{
    const opt=e.target.closest(".quiz-opt");
    if(opt){
      const wrap=opt.closest("[data-quiz]");
      const fs=opt.closest(".quiz-q");
      const ans=Number(fs.dataset.answer);
      const picked=Number(opt.dataset.o);
      fs.querySelectorAll(".quiz-opt").forEach(btn=>{
        const oi=Number(btn.dataset.o);
        btn.classList.remove("selected","correct","incorrect");
        btn.setAttribute("aria-pressed",String(oi===picked));
        if(oi===picked)btn.classList.add(oi===ans?"correct":"incorrect");
        else if(oi===ans&&picked!==ans)btn.classList.add("correct");
      });
      fs.dataset.state=picked===ans?"right":"wrong";
      const fb=fs.querySelector(".quiz-feedback");
      const keyItem=wrap.querySelectorAll(".answer-list li")[Number(opt.dataset.q)];
      fb.hidden=false;
      fb.className="quiz-feedback "+(picked===ans?"is-right":"is-wrong");
      fb.innerHTML=`<strong>${picked===ans?"Correct!":"Not quite — answer is "+letters[ans]+"."}</strong> `+(keyItem?keyItem.innerHTML.replace(/^<strong>.*?<\/strong>\s*—\s*/,""):"");
      const allQs=[...wrap.querySelectorAll(".quiz-q")];
      const answered=allQs.filter(el=>el.dataset.state).length;
      const right=allQs.filter(el=>el.dataset.state==="right").length;
      wrap.querySelector(".quiz-score").textContent=`Progress: ${answered} / ${allQs.length} answered · ${right} correct`;
      return;
    }
    const reset=e.target.closest(".quiz-reset");
    if(reset){
      const wrap=reset.closest("[data-quiz]");
      wrap.querySelectorAll(".quiz-q").forEach(fs=>{
        delete fs.dataset.state;
        fs.querySelectorAll(".quiz-opt").forEach(btn=>{
          btn.classList.remove("selected","correct","incorrect");
          btn.setAttribute("aria-pressed","false");
        });
        const fb=fs.querySelector(".quiz-feedback");
        fb.hidden=true;fb.innerHTML="";
      });
      wrap.querySelector(".quiz-score").textContent="Select an option to check your understanding.";
    }
  });


  // Each draw is a pure projection of the current step and control values.
  function panel(host,title,options=""){
    host.innerHTML=`<div class="panel"><div class="panelhead"><strong>${title}</strong><span class="status"></span></div>
      ${options?`<div class="controls">${options}</div>`:""}
      <div class="canvas"></div><div class="note" aria-live="polite"></div></div><div class="extra"></div>`;
    return Object.fromEntries(["panel","status","canvas","note","extra"].map(k=>[k,host.querySelector("."+k)]));
  }
  function stepper(ui,total,draw,start=0){
    let step=start;
    const bar=document.createElement("div");
    bar.className="controls";
    bar.innerHTML='<button>Reset</button><button>← Back</button><button class="primary">Next step →</button>';
    ui.panel.append(bar);
    const [reset,back,next]=bar.children;
    function go(i){
      step=Math.max(0,Math.min(total()-1,i));
      ui.status.textContent=`${pad(step+1)} / ${pad(total())}`;
      back.disabled=step===0;next.disabled=step===total()-1;
      draw(step);
    }
    reset.onclick=()=>go(0);back.onclick=()=>go(step-1);next.onclick=()=>go(step+1);
    ui.panel.onchange=()=>go(0);
    go(start);
  }
  function svg(body,height,label,cls=""){
    return `<svg class="${cls}" viewBox="0 0 620 ${height}" role="group" aria-label="${label}">${body}</svg>`;
  }
  function box(x,y,w,title,sub,active=false,index=null){
    return `<g class="node ${active?"active":""}" transform="translate(${x} ${y})"
      ${index===null?"":`tabindex="0" role="button" aria-pressed="${active}" data-node="${index}" aria-label="${title}"`}>
      <rect width="${w}" height="68" rx="10"/>
      <text x="${w/2}" y="28" text-anchor="middle" font-weight="bold">${title}</text>
      <text x="${w/2}" y="50" text-anchor="middle" font-size="14">${sub}</text></g>`;
  }
  function arrow(x,y,X,Y,dashed=false){
    return `<g stroke="currentColor" stroke-width="2" fill="none"><path d="M${x} ${y}L${X} ${Y}" ${dashed?'stroke-dasharray="5 4"':""}/>
      <path transform="translate(${X} ${Y}) rotate(${Math.atan2(Y-y,X-x)*180/Math.PI})" d="M-8 -5L0 0 -8 5"/></g>`;
  }
  function memory(host){
    const steps=[
      ["a = []","The name a owns one reference to a new tracked list."],
      ["b = []","Both lists are reachable from local names. Counts include only the strong edges drawn here."],
      ["alias = a","A second binding raises A’s count without copying its contents."],
      ["a.append(b)","List A now holds a strong reference to B."],
      ["b.append(a)","B points back to A. The cycle is live because the names still reach it."],
      ["gc.collect(0)","Both survive a young-generation collection and move into generation 1 in this CPython 3.13 model."],
      ["del alias","Removing an alias drops one reference. It leaves the list intact."],
      ["del a","B still reaches A, even though its original binding is gone."],
      ["del b","No root reaches either list. Each still has one incoming edge, so reference counts alone cannot reclaim them."],
      ["gc.collect(0)","A young-only collection skips this older cycle."],
      ["gc.collect(1)","The collector discounts internal edges and finds no external owner. Clearing the cycle releases both lists."]
    ];
    const ui=panel(host,"CPython 3.13 · heap");
    stepper(ui,()=>steps.length,i=>{
      let body='<text x="20" y="23">ROOTS</text><text x="265" y="23">OBJECTS</text>';
      if(i<10){
        const alias=i>=2&&i<6, a=i<7, b=i>=1&&i<8;
        const gen=i>=5?1:0;
        if(a)body+=box(20,46,125,"a",alias?"+ alias":"local")+arrow(145,80,263,80);
        if(b)body+=box(20,166,125,"b","local")+arrow(145,200,263,200);
        if(!a&&!b)body+='<text x="20" y="135">No bindings</text>';
        body+=box(265,46,190,"list A · gen "+gen,"refcnt = "+(+a+Number(alias)+Number(i>=4)),true);
        if(i>=1)body+=box(265,166,190,"list B · gen "+gen,"refcnt = "+(+b+Number(i>=3)),true);
        if(i>=3)body+=arrow(334,114,334,164);
        if(i>=4)body+=arrow(386,166,386,116);
        body+=`<text x="468" y="85">${i>=8?"isolated":"reachable"}</text>`;
      }else body+='<text x="310" y="130" text-anchor="middle">Cycle reclaimed · 0 lists remain</text>';
      ui.canvas.innerHTML=svg(body,255,"Strong references between names and lists");
      ui.note.innerHTML=`<code>${steps[i][0]}</code> &nbsp; ${steps[i][1]}`;
      ui.extra.innerHTML=block({question:"Why might a live interpreter show different counts?",answer:"This model assumes a conventional GIL build, explicit collections and no observers. A debugger or a call to sys.getrefcount can add temporary owners. Automatic collections can also change when an object is promoted."})+
        code("import gc\n\ngc.disable()\ntry:\n"+steps.slice(0,i+1).map(([s])=>"    "+s).join("\n")+"\nfinally:\n    gc.enable()","python","Replay in a fresh interpreter");
    },1);
  }
  function lookup(host){
    const ui=panel(host,"account.limit",`<label>Account.limit<select><option>Absent</option><option>Plain value</option></select></label>
      <label>Base.limit<select><option>Data descriptor</option><option>Non-data descriptor</option><option>Plain value</option><option>Absent</option></select></label>
      <label>Instance key<select><option>Present</option><option>Absent</option></select></label>
      <label>__getattr__<select><option>Defined</option><option>Absent</option></select></label>`);
    function path(){
      const [own,base,missing,noFallback]=[...host.querySelectorAll("select")].map(s=>s.selectedIndex);
      const kind=own?2:base;
      const steps=[["Search C3 MRO · Account → Base → object",own?"Account defines limit. The search stops before Base, even if Base has a data descriptor.":kind===3?"No class defines limit.":"Base supplies the first matching class entry."]];
      steps.push(["Data descriptor",kind===0?"The candidate defines __get__ and __set__. Call its getter before inspecting instance state. Result: 100.":"No readable data descriptor wins."]);
      if(kind!==0){
        steps.push(["Instance __dict__",missing?"The instance has no limit key.":"The stored instance value wins. Result: 25."]);
        if(missing){
          steps.push(["Non-data descriptor",kind===1?"Invoke __get__(account, Account). Result: 50.":"The candidate has no getter."]);
          if(kind!==1){
            steps.push(["Class value",kind===2?"Return the class entry unchanged. Result: 75.":"No class entry exists. Default lookup raises AttributeError."]);
            if(kind===3)steps.push(["__getattr__",noFallback?"No fallback exists. AttributeError propagates.":"The fallback handles the missing name. Result: 0."]);
          }
        }
      }
      return steps;
    }
    stepper(ui,()=>path().length,i=>{
      const steps=path();
      ui.canvas.innerHTML=`<ol class="trace">${steps.map(([label],j)=>`<li class="${j===i?"active":j<i?"past":""}">${pad(j+1)} &nbsp; ${label}</li>`).join("")}</ol>`;
      ui.note.textContent=steps[i][1];
    });
    ui.extra.innerHTML=block({question:"Can a property without a setter be shadowed?",answer:"A property is a data descriptor even when assignment raises AttributeError. A matching instance key cannot override it under normal lookup. A custom __getattribute__ can change this algorithm, and an AttributeError from a getter can trigger __getattr__."});
  }
  function schedule(host){
    const ui=panel(host,"Two jobs · A and B",'<label>Work order<select><option>I/O first</option><option>CPU first</option></select></label>');
    // W = waiting on I/O, C = running, Q = ready but queued.
    const first=[
      ["Blocking loop","WWCCC.....",".....WWCCC"],
      ["GIL threads","WWCQCQC.","WWQCQCQC"],
      ["Free-threaded","WWCCC...","WWCCC..."],
      ["Async tasks","WWCCC...","WWQQQCCC"]
    ];
    const second=[
      ["Blocking loop","CCCWW.....",".....CCCWW"],
      ["GIL threads","CQCQCWW.","QCQCQCWW"],
      ["Free-threaded","CCCWW...","CCCWW..."],
      ["Async tasks","CCCWWQ..","QQQCCCWW"]
    ];
    const descriptions=[
      "Blocking I/O stalls the event loop. Job B cannot start until A returns.",
      "I/O can overlap. One thread at a time executes Python CPU work under the GIL. Alternation illustrates one possible schedule.",
      "Two cores can run independent Python work together when the GIL is disabled. Locks and extension behavior can limit scaling.",
      "Awaiting I/O yields control. CPU segments run until the next suspension. A completed I/O operation can still wait for a busy loop."
    ];
    const symbols={C:"CPU",W:"I/O",Q:"Wait",".":"·"};
    stepper(ui,()=>10,i=>{
      const rows=host.querySelector("select").selectedIndex?second:first;
      ui.canvas.innerHTML=`<div class="timeline" style="grid-template-columns:135px repeat(10,1fr)"><span>Tick</span>${Array.from({length:10},(_,n)=>`<b>${n+1}</b>`).join("")}${
        rows.map(([name,...jobs])=>jobs.map((job,k)=>`<span>${k?"↳ B":name+" A"}</span>`+[...job.padEnd(10,".")].map((s,n)=>`<b class="${s==="C"?"cpu":s==="W"?"":"wait"} ${n===i?"now":n>i?"future":""}">${symbols[s]}</b>`).join("")).join("")).join("")
      }</div>`;
      ui.note.textContent=`Tick ${i+1} · ${rows.map(([name,a,b])=>name+" "+[a,b].map(j=>symbols[j[i]||"."]).join("/")).join(" · ")}`;
    });
    ui.extra.innerHTML='<p class="muted">Read each pair as A / B. Wait means runnable but queued. A dot means idle or finished. Ticks are illustrative, with no scheduling cost.</p>'+
      block({table:[["Model","What determines progress?"],...first.map(([name],i)=>[name,descriptions[i]])]});
  }


  let stages=[];
  function pipeline(host){
    if (!stages.length) {
      host.innerHTML='<p role="status">Loading the local PulseFlow source…</p>';
      return;
    }
    const routes=[
      ["Stored event",[0,1,2,3,4,5,7],"A valid event and its outcome commit together."],
      ["Invalid input",[0,1,2,3,6],"Validation fails before any sink attempt. The original bytes enter quarantine."],
      ["Retry exhausted",[0,1,2,3,4,5,6],"Each admitted attempt fails transiently. Once the budget runs out, the worker requests quarantine."],
      ["Circuit open",[0,1,2,3,4,5,6],"Admission fails immediately at the breaker. The worker bypasses the normal sink."],
      ["Replayed event",[0,1,2,3,4,5,7],"An existing event with the same canonical body is counted as a duplicate."],
      ["Conflicting ID",[0,1,2,3,4,5,7,6],"The transaction sees different content under a committed ID. It retains the original and quarantines the conflict."]
    ];
    const options=routes.map(([name],i)=>`<option value="${i}">${esc(name)}</option>`).join("");
    const ui=panel(host,"PulseFlow · record path",`<label>Scenario<select>${options}</select></label><button data-advance>Next stage →</button>`);
    const narrow=matchMedia("(max-width: 550px)").matches;
    const positions=narrow
      ? [[22,10],[230,10],[230,115],[22,115],[22,220],[230,220],[22,325],[230,325]]
      : [[10,12],[224,12],[438,12],[438,125],[224,125],[10,125],[438,250],[10,250]];
    const edges=narrow?[
      [0,1,arrow(194,44,228,44)],[1,2,arrow(316,78,316,113)],
      [2,3,arrow(230,149,196,149)],[3,4,arrow(108,183,108,218)],
      [4,5,arrow(194,254,228,254)],[5,7,arrow(316,288,316,323)],
      [3,6,'<path stroke="currentColor" stroke-width="2" fill="none" stroke-dasharray="5 4" d="M22 149H6V359"/>'+arrow(6,359,20,359,true)],
      [5,6,arrow(245,288,180,323,true)],[7,6,arrow(230,359,196,359,true)]
    ]:[
      [0,1,arrow(182,46,222,46)],[1,2,arrow(396,46,436,46)],
      [2,3,arrow(524,80,524,123)],[3,4,arrow(438,159,398,159)],
      [4,5,arrow(224,159,184,159)],[5,7,arrow(96,193,96,248)],
      [3,6,arrow(524,193,524,248,true)],[5,6,arrow(161,193,436,270,true)],
      [7,6,arrow(182,284,436,284,true)]
    ];
    const markup=edges.map(([, ,line])=>`<g class="route-edge">${line}</g>`).join("")+
      stages.map(([title,sub],i)=>box(...positions[i],172,title,sub,false,i)).join("");
    ui.canvas.innerHTML=svg(markup,335,"Pipeline stages","flow");
    if(narrow)ui.canvas.querySelector("svg").setAttribute("viewBox","0 0 416 405");
    const nodes=[...ui.canvas.querySelectorAll("[data-node]")];
    const paths=[...ui.canvas.querySelectorAll(".route-edge")];
    const picker=host.querySelector("select"), next=host.querySelector("[data-advance]");
    const summary=document.createElement("div");
    summary.className="scenario";
    ui.canvas.before(summary);
    let selected=0;
    function select(i){
      selected=i;
      const [,route,description]=routes[picker.selectedIndex];
      const index=route.indexOf(i);
      nodes.forEach((node,k)=>{
        node.classList.toggle("active",k===i);
        node.classList.toggle("bypass",!route.includes(k)&&k!==i);
        node.setAttribute("aria-pressed",String(k===i));
      });
      paths.forEach((edge,k)=>{
        const [a,b]=edges[k];
        const at=route.indexOf(a);
        edge.classList.toggle("used",at>=0&&route[at+1]===b);
      });
      const [title,,policy,source,filename]=stages[i];
      summary.textContent=description;
      next.textContent=index===route.length-1?"Restart path ↻":index<0?"Start path →":"Next stage →";
      ui.status.textContent=index===-1?"Outside path":`Stage ${index+1} / ${route.length}`;
      ui.note.innerHTML=`<strong>${esc(title)}</strong> · ${esc(policy)}`;
      ui.extra.innerHTML=code(source,"python",filename+" · "+title);
    }
    picker.onchange=()=>select(0);
    next.onclick=()=>{
      const route=routes[picker.selectedIndex][1];
      select(route[(route.indexOf(selected)+1)%route.length]);
      const rect=nodes[selected].getBoundingClientRect(), canvas=ui.canvas.getBoundingClientRect();
      if(rect.right>canvas.right||rect.left<canvas.left)ui.canvas.scrollLeft+=rect.left-canvas.left-12;
    };
    nodes.forEach((node,i)=>{
      node.onclick=()=>select(i);
      node.onkeydown=e=>{
        if(["Enter"," "].includes(e.key)){e.preventDefault();select(i)}
      };
    });
    select(0);
  }
  matchMedia("(max-width: 550px)").addEventListener("change",()=>{
    all('[data-lab="pipeline"]').forEach(host=>{
      const route=host.querySelector("select")?.selectedIndex;
      const selected=host.querySelector('[aria-pressed="true"]')?.dataset.node;
      pipeline(host);
      if(route!==undefined && selected!==undefined){
        host.querySelector("select").selectedIndex=route;
        host.querySelector('[data-node="'+selected+'"]').dispatchEvent(new Event("click"));
      }
    });
  });
  const widgets={memory,lookup,schedule,pipeline};
  function labPage(){
    return `<div class="eyebrow">Advanced Python programming</div>
      <h1>Interactive labs</h1>
      <p class="lead">Explore Python’s runtime one decision at a time, from a single reference to a fault-tolerant data pipeline.</p>`+
      labs.map(([id,title,description],i)=>`<section id="${id}"><div class="eyebrow">Lab ${pad(i+1)}</div>
        <h2>${esc(title)}</h2><p>${esc(description)}</p><div data-lab="${id}"></div></section>`).join("");
  }
  function lesson(t){
    const head=`<div class="eyebrow">Module ${pad(t.mod)} · ${esc(names[t.mod-1])}</div><h1>${esc(t.title)}</h1>`;
    if(!t.sections){
      const [id,title]=labs[[0,1,2,3,3][t.mod-1]];
      return head+`<p class="lead">This lesson is scheduled for Phase ${t.mod+1}. Its content loads from <code>data/module${t.mod}.js</code>.</p>
        <a class="btn" href="#labs/${id}">Open lab · ${esc(title)} →</a>`;
    }
    const next=topics[topics.indexOf(t)+1];
    const labels=t.mod===5?mod5Tiers:tiers;
    return head+t.sections.map((blocks,i)=>{
      let exIdx=0;
      const body=blocks.map(b=>b?.exercise?renderExercise(b.exercise,b.exercise.number??++exIdx):block(b)).join("");
      return `<section id="part-${i+1}"><h2>${esc(labels[i])}</h2>${body}</section>`;
    }).join("")+
      `<div class="foot"><button class="primary" id="complete"></button><a href="#${next?.id||"labs"}">${esc(next?.title||"Interactive labs")} →</a></div>`;
  }
  let page="", revision=0, sections=[];
  function track(){
    const current=sections.filter(s=>s.getBoundingClientRect().top<135).pop()||sections[0];
    const last=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2;
    all("#toc a").forEach((a,i)=>{
      if(last?i===sections.length-1:sections[i]===current)a.setAttribute("aria-current","location");
      else a.removeAttribute("aria-current");
    });
  }
  window.addEventListener("scroll",track,{passive:true});
  async function route(){
    const ticket=++revision;
    const [key,anchor]=location.hash.slice(1).split("/");
    const t=topics.find(t=>t.id===key);
    const target=t?.id||"labs";
    if(t&&!t.sections){
      await load(t.mod);
      if(ticket!==revision)return;
    }
    if(page!==target||!sections.length){
      page=target;
      document.title=(t?.title||"Interactive labs")+" · Python Field Guide";
      main.innerHTML=t?lesson(t):labPage();
      all("[data-lab]").forEach(host=>widgets[host.dataset.lab](host));
      sections=all("main section");
      $("#outline").hidden=!sections.length;
      $("#toc").innerHTML=sections.map(s=>`<a href="#${page}/${s.id}">${esc(s.querySelector("h2").textContent)}</a>`).join("");
      const complete=$("#complete");
      if(complete){
        const update=()=>{
          complete.textContent=done.has(page)?"✓ Completed · Undo":"Mark complete";
          complete.setAttribute("aria-pressed",String(done.has(page)));
          progress();
        };
        complete.onclick=()=>{
          if(done.has(page))done.delete(page);else done.add(page);
          save("completed",[...done]);update();
        };
        update();
      }
    }
    all("#nav a").forEach(a=>{
      if(a.hash==="#"+(t?target:anchor?"labs/"+anchor:"labs")){
        a.setAttribute("aria-current","page");
        const group=a.closest("details");
        if(group)group.open=true;
      }else a.removeAttribute("aria-current");
    });
    main.focus({preventScroll:true});
    const section=sections.find(s=>s.id===anchor);
    if(section)section.scrollIntoView();else window.scrollTo(0,0);
    track();
  }
  installed.split(/\s+/).filter(n=>/^[1-5]$/.test(n)).forEach(n=>load(Number(n)));
  window.addEventListener("hashchange",route);
  route();
})();

