// FLIP Sampler — panel styles (vintage hardware sampler look: grey chassis, green LCD, rubber pads).
const CrateCSS = `
:host{all:initial}
:focus{outline:none}
:focus-visible{outline:2px solid #f5a623;outline-offset:2px;border-radius:3px}
*{box-sizing:border-box;margin:0;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif}
[hidden]{display:none!important}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
select,input{font:inherit;color:inherit}
.grow{flex:1}
.panel,.pill{--chassis:#cbc8bf;--chassis2:#bebab1;--edge:#8f8b83;--cheek:#2b2a28;--ink:#2e2d2a;--ink2:#5d5b56;
  --key2:#d6d2c7;--navy:#34465f;--red:#cf3b2d;--lcd:#a7c54a;--lcd2:#8fb03a;--lcdink:#1e2b0b}
.pill{position:fixed;right:20px;bottom:20px;display:flex;align-items:center;gap:8px;padding:8px 10px 8px 12px;border-radius:6px;
  background:linear-gradient(#d4d1c9,#bfbcb3);color:var(--ink);border:1px solid var(--edge);border-left:6px solid var(--cheek);border-right:6px solid var(--cheek);
  box-shadow:0 8px 24px rgba(0,0,0,.45);font-weight:900;font-size:12px;letter-spacing:.16em}
.pill b{color:var(--red);font-style:italic}
.pill-x{margin-left:4px;opacity:.5;font-weight:400;letter-spacing:0;font-size:15px}
.pill-x:hover{opacity:1}
.led{display:inline-block;width:7px;height:7px;border-radius:50%;background:#6b2a22;box-shadow:inset 0 1px 1px rgba(0,0,0,.5);flex:none;transition:background .15s,box-shadow .15s}
.on>.led,.led.on{background:#ff3b24;box-shadow:0 0 6px #ff3b24,0 0 2px #ff8a70 inset}
.blink>.led{animation:blink .6s steps(2) infinite}
.panel{position:fixed;width:520px;max-height:calc(100vh - 8px);overflow:auto;color:var(--ink);
  background:linear-gradient(180deg,#d3d0c8 0%,var(--chassis) 30%,var(--chassis2) 100%);
  border:1px solid #77736b;border-left:12px solid var(--cheek);border-right:12px solid var(--cheek);border-radius:10px;
  box-shadow:0 28px 70px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.5);font-size:11px;line-height:1.3;scrollbar-width:thin;scrollbar-color:var(--edge) transparent}
header{display:flex;align-items:center;gap:12px;padding:10px 14px 8px;cursor:grab;user-select:none;position:sticky;top:0;z-index:3;
  background:linear-gradient(#d8d5cd,#ccc9c0);border-bottom:1px solid #a9a59c}
.brand{display:flex;align-items:center;gap:9px}
.brand b{font-weight:900;font-size:22px;line-height:1;letter-spacing:.06em;color:var(--red);font-style:italic;text-shadow:0 1px 0 rgba(255,255,255,.45)}
.brand small{align-self:flex-end;padding-bottom:3px}
.brand small{font-size:8.5px;letter-spacing:.14em;color:var(--ink2);font-weight:700}
.vents{flex:1;height:22px;background:repeating-linear-gradient(180deg,#5d5a54 0 2px,transparent 2px 5px);border-radius:2px;opacity:.55;max-width:130px;margin-left:auto}
.win{display:flex;gap:4px}
.hist{display:flex;gap:3px}
.hist button{width:24px;height:22px;border-radius:3px;background:linear-gradient(#ebe7dd,#d2cec3);border:1px solid var(--edge);border-bottom-width:2px;color:var(--ink);font-size:13px;line-height:1;cursor:pointer}
.hist button:disabled{opacity:.35;cursor:default}
.win button{width:24px;height:22px;border-radius:3px;background:linear-gradient(#ebe7dd,#d2cec3);border:1px solid var(--edge);border-bottom-width:2px;color:var(--ink);font-size:14px;line-height:1}
.bezel{margin:10px 14px 0;background:#1d1c1b;border-radius:5px;padding:7px;box-shadow:inset 0 2px 4px rgba(0,0,0,.6),0 1px 0 rgba(255,255,255,.6)}
.lcd{background:linear-gradient(180deg,var(--lcd) 0%,#9dbc42 60%,var(--lcd2) 100%);border-radius:2px;padding:5px 7px 4px;color:var(--lcdink);
  box-shadow:inset 0 0 18px rgba(30,43,11,.35);font:700 10.5px ui-monospace,"SF Mono",Menlo,Consolas,monospace;letter-spacing:.04em;position:relative}
.lcd-top{display:flex;gap:10px;border-bottom:1px dashed rgba(30,43,11,.45);padding-bottom:3px;white-space:nowrap;overflow:hidden}
.lcd-mode{background:var(--lcdink);color:var(--lcd);padding:0 5px}
.lcd-pos{margin-left:auto}
.lcd-rec{min-width:58px;text-align:right}
.drag-row{flex-wrap:nowrap}
.drag-chips{display:flex;flex-wrap:wrap;gap:3px}
.dchip{cursor:grab;min-width:24px;transition:box-shadow .12s,filter .12s}
.dchip.warming{box-shadow:0 1px 0 rgba(255,255,255,.6) inset,inset 0 -2px 0 #d9a72f;animation:warmPulse .65s ease-in-out infinite}
.dchip.ready{box-shadow:0 1px 0 rgba(255,255,255,.6) inset,inset 0 -2px 0 #7fa328}
.dchip:active{cursor:grabbing}
.marks-row{flex-wrap:nowrap}
.mark-list{display:flex;flex-wrap:wrap;gap:3px;align-items:center;min-width:0;flex:1}
.mark-chip{font:700 8.5px ui-monospace,Menlo,monospace}
.nv-row{flex-wrap:nowrap}
.nv-row .nv-val{flex:1;min-width:60px;height:18px}
.nv-row .nv-v{font-style:normal;min-width:44px;text-align:right;padding:2px 4px;font-size:9px}
.hold-erase.on{background:#ff3b24;color:#fff;border-color:#7d1f16;box-shadow:0 0 8px rgba(255,59,36,.7)}
.clr-rec.has-rec{background:linear-gradient(#f6d27a,#e0ae3e);border-color:#8a6418;color:#2b1f05}
.padrec-row{flex-wrap:nowrap}
.padrec-drag{display:flex;align-items:center;gap:4px}
@keyframes warmPulse{50%{filter:brightness(1.09);opacity:.78}}
.lanes-row .laneb.sel{background:linear-gradient(#f2c14e,#d9a72f);border-color:#9a7418}
.lane{display:grid;grid-template-columns:54px repeat(16,1fr) 26px 16px 16px;gap:3px;height:52px;padding:4px 8px;margin-bottom:8px;background:#3b3a37;border-radius:6px;cursor:ns-resize;touch-action:none;user-select:none}
.lane .lc:first-child{grid-column-start:2}
.lc{position:relative;background:#3a3936;border-radius:2px;overflow:hidden}
.lc.beat{background:#45443f}
.lc i{position:absolute;left:0;right:0;bottom:0;background:#8fb03a;opacity:.45}
.lc.has i{opacity:1}
.lc.def i{background:#6d7d3a}
.lc em{position:absolute;left:0;right:0;top:1px;text-align:center;font:700 8px ui-monospace,Menlo,monospace;color:#d8e8a0;font-style:normal;pointer-events:none}
.crate-tags{flex-wrap:wrap;gap:3px}
.ctag.sel{background:linear-gradient(#f2c14e,#d9a72f);border-color:#9a7418}
.crate-it{gap:5px}
.crate-it>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.crate-it .lcdsel{font-size:9px;padding:1px 2px;max-width:86px}
.groove-view{display:grid;grid-template-columns:repeat(16,1fr);width:170px;height:16px;padding:2px 4px;background:linear-gradient(var(--lcd),var(--lcd2));border:2px solid #1d1c1b;border-radius:2px}
.groove-view i{justify-self:center;width:2px;height:100%;background:#1e2b0b;opacity:.55;transition:transform .2s}
.groove-view i.q{opacity:1}
.lcd-save{min-width:44px;text-align:right;opacity:.75}
.lcd-save:not(:empty){animation:blink 1s steps(2) infinite}
.lcd-screen{position:relative;height:80px;margin:3px 0 0}
.lcd-screen.drop{outline:2px dashed var(--lcdink);outline-offset:-3px;background:rgba(30,43,11,.14)}
.lcd-drop{display:none;position:absolute;inset:0;align-items:center;justify-content:center;background:rgba(167,197,74,.92);color:var(--lcdink);font-weight:900;letter-spacing:.14em;pointer-events:none}
.lcd-screen.drop .lcd-drop{display:flex}
.wave{display:block;width:100%;height:80px;cursor:crosshair;touch-action:none}
.lcd-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;line-height:1.7;pointer-events:none;letter-spacing:.12em}
.lcd-busy{position:absolute;right:2px;bottom:2px;opacity:0}
.lcd-busy.on{opacity:1;animation:blink .8s steps(2) infinite}
@keyframes blink{50%{opacity:.2}}
.lcd-msg{border-top:1px dashed rgba(30,43,11,.45);padding-top:3px;min-height:15px}
.under-lcd{display:flex;justify-content:space-between;gap:8px;margin:5px 16px 0;font-size:8.5px;letter-spacing:.08em;color:var(--ink2);font-weight:700}
.sel-info{font-family:ui-monospace,Menlo,monospace;color:var(--ink);white-space:nowrap}
.hint{text-align:right}
.modes{display:grid;grid-template-columns:repeat(8,1fr);gap:4px;margin:10px 14px 0;padding:7px;background:#b5b1a8;border-radius:5px;box-shadow:inset 0 1px 3px rgba(0,0,0,.25)}
.modes button{display:flex;flex-direction:column;align-items:center;gap:4px;padding:5px 0 6px;border-radius:3px;
  background:linear-gradient(#45597a,var(--navy));color:#eef0f4;border:1px solid #1f2a3a;border-bottom-width:3px;font-weight:800;font-size:8.5px;letter-spacing:.05em}
.modes button:active{transform:translateY(1px);border-bottom-width:2px}
.transport{display:flex;align-items:center;gap:4px;margin:8px 14px 0;padding:6px 7px;background:#3b3a37;border-radius:5px;box-shadow:inset 0 2px 4px rgba(0,0,0,.5)}
.transport .lbl{color:#d8d4ca}
.transport .k{padding:6px 7px;font-size:9.5px;gap:4px}
.transport .k.sm{padding:5px 6px;font-size:8.5px}
.t-bpm{width:48px;text-align:center;font-size:11px;padding:3px 4px;-moz-appearance:textfield}
.t-bpm::-webkit-inner-spin-button{display:none}
.t-crate{padding:3px 2px;font-size:9px}
.t-pos{min-width:44px;text-align:center;padding:4px 4px}
.page{padding:10px 14px 14px;display:flex;flex-direction:column;gap:9px}
.row{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.row.tight{gap:10px}
.row.compact{gap:5px}
.row.compact .k{padding:6px 7px;font-size:9.5px;gap:4px}
.row.compact .k.sm{padding:5px 6px;font-size:8.5px}
.row.compact .k.xs{padding:3px 5px;font-size:8.5px;min-width:20px}
.row.compact .lcdsel{padding:3px 4px;font-size:9px}
.lbl{font-weight:800;font-size:9px;letter-spacing:.14em;color:var(--ink);text-transform:uppercase}
.lbl em{font-style:normal;font-family:ui-monospace,Menlo,monospace;color:var(--ink2)}
.note{font-size:8.5px;letter-spacing:.08em;color:var(--ink2);font-weight:700}
.note.para{line-height:1.5}
.sect{font-weight:900;font-size:9.5px;letter-spacing:.18em;color:var(--ink);border-bottom:1px solid #a7a399;padding-bottom:3px;margin-top:4px}
.k{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 10px;border-radius:3px;white-space:nowrap;
  background:linear-gradient(#f1ede4,var(--key2));color:var(--ink);border:1px solid var(--edge);border-bottom-width:3px;
  font-weight:800;font-size:10px;letter-spacing:.08em;box-shadow:0 1px 0 rgba(255,255,255,.6) inset}
.k:hover{filter:brightness(1.03)}
.k:active,.k.working{transform:translateY(1px);border-bottom-width:2px;margin-bottom:1px}
.k.sm{padding:5px 8px;font-size:9px}
.k.xs{padding:3px 5px;font-size:9px;border-bottom-width:2px;min-width:22px}
.k.dark{background:linear-gradient(#7b7974,#62605c);color:#f3f0e9;border-color:#3e3d3a}
.k.red{background:linear-gradient(#df4a3b,#bf3426);color:#fff;border-color:#7d1f16}
.k.red.on{background:#ff3b24;box-shadow:0 0 10px rgba(255,59,36,.8)}
.k.sel{background:linear-gradient(#f6d27a,#e0ae3e);border-color:#8a6418}
.k.big-w{padding:9px 18px}
.k:disabled{opacity:.35;cursor:default}
.lcdsel,.lcdbox{background:linear-gradient(var(--lcd),var(--lcd2));color:var(--lcdink);border:2px solid #1d1c1b;border-radius:3px;
  font:700 10px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;padding:4px 6px}
.lcdsel{cursor:pointer}
.recent{flex:1;min-width:0}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:22px;background:transparent;cursor:pointer}
input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:2px;background:#3a3936;box-shadow:inset 0 1px 2px #000}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:22px;margin-top:-8px;border-radius:2px;
  background:linear-gradient(90deg,#d9d5cb 0 42%,#2e2d2a 42% 58%,#d9d5cb 58%);border:1px solid #6f6c66;box-shadow:0 2px 3px rgba(0,0,0,.35)}
.box{background:var(--chassis2);border:1px solid #a7a399;border-radius:5px;padding:8px 10px;box-shadow:inset 0 1px 2px rgba(0,0,0,.12)}
.faders{display:grid;gap:5px}
.fd{display:grid;grid-template-columns:52px 1fr 66px;align-items:center;gap:10px}
.fd em{font-style:normal;text-align:right}
.pads{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:10px;background:#3b3a37;border-radius:6px;box-shadow:inset 0 2px 5px rgba(0,0,0,.6);touch-action:none}
.pad{position:relative;height:50px;border-radius:4px;background:linear-gradient(160deg,#a3a19b,#878580);border:1px solid #5c5a56;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 -2px 3px rgba(0,0,0,.25),0 2px 0 #2a2927;color:#2a2927;transition:transform .04s}
.pad b{position:absolute;top:4px;left:7px;font-size:11px;font-weight:900}
.pad small{position:absolute;bottom:4px;left:7px;font:700 9px ui-monospace,Menlo,monospace;color:#3d3c38}
.pad u{position:absolute;bottom:4px;right:7px;text-decoration:none;font-size:9px;font-weight:800;color:#4a4844}
.pad.down,.pad:active{transform:translateY(1px);background:linear-gradient(160deg,#b9b6af,#9a9892)}
.pad.off{opacity:.4;pointer-events:none}
.pad.edit{box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 0 0 2px #f0b43c,0 2px 0 #2a2927}
.pad.hit{animation:hit .3s ease-out}
@keyframes hit{0%{background:#cfccc4;box-shadow:0 0 0 2px #ff3b24,inset 0 0 12px rgba(255,59,36,.4)}}
.pads.tiny{display:grid;gap:5px;padding:7px;width:164px;flex:none}
.pads.tiny .pad{height:32px}
.pads.tiny .pad b{font-size:10px;top:3px;left:5px}
.pad-top{display:flex;gap:10px;align-items:stretch}
.pad-side{display:flex;flex-direction:column;gap:7px;flex:1}
.pad-title{font:700 12px ui-monospace,Menlo,monospace}
.strips{display:flex;flex-direction:column;gap:6px}
.strip{display:grid;grid-template-columns:64px 1fr auto auto 92px;align-items:center;gap:6px}
.strip .swave{width:100%;height:26px;background:linear-gradient(var(--lcd),var(--lcd2));border:2px solid #1d1c1b;border-radius:3px}
.strip.empty .swave{opacity:.6}
.strip.silent .swave,.strip.silent .sname{opacity:.45}
.sname{text-align:center}
.mini{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}
.kits{gap:4px}
.kits .k.sm{padding:5px 6.5px;font-size:8.5px;gap:4px}
.k.kit.add{border-style:dashed}
.grid{display:grid;grid-template-columns:54px repeat(16,1fr) 26px 16px 16px;gap:3px;padding:8px;background:#3b3a37;border-radius:6px;box-shadow:inset 0 2px 5px rgba(0,0,0,.6)}
.lab{font-weight:800;font-size:8.5px;letter-spacing:.06em;color:#e6e2d8;text-align:left;padding:0 3px;border-radius:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;height:20px}
.lab:hover{background:#55534f}
.lab.drop{outline:1px dashed #ff3b24}
.chops-lab{color:#f0b43c;margin-top:4px}
.cell{position:relative;height:20px;border-radius:2px;background:linear-gradient(#8a8883,#75736e);border:1px solid #2a2927;padding:0}
.cell.beat{background:linear-gradient(#a19f99,#8a8883)}
.cell:hover{filter:brightness(1.12)}
.cell.on{background:#ff3b24;box-shadow:0 0 7px rgba(255,59,36,.85)}
.cell.ghost{background:#a3463a}
.cell.recd::after{content:"";position:absolute;right:2px;top:2px;width:5px;height:5px;border-radius:50%;background:#f0b43c;box-shadow:0 0 4px #f0b43c}
.cell.now{outline:2px solid rgba(255,255,255,.8);outline-offset:-2px}
.cell.chopc{margin-top:4px;font:800 8.5px ui-monospace,Menlo,monospace;color:#2a1a00}
.cell.chopc.on{background:#f0b43c;box-shadow:0 0 7px rgba(240,180,60,.8)}
.sw{height:20px;border-radius:2px;font:700 8.5px ui-monospace,Menlo,monospace;background:#22211f;color:#a7c54a;border:1px solid #111}
.sw.g{color:#6f6c66}
.chopc+.sw,.chops-sw{margin-top:4px}
.chop-sel{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.chop-pads{display:grid;grid-template-columns:repeat(8,1fr);gap:3px;flex:1}
.chop-pads .on{background:#f0b43c;border-color:#8a6418}
.mixer{flex-wrap:nowrap}
.module{background:linear-gradient(#c5c2b9,#b9b5ac);border:1px solid #a19d94;border-radius:6px;padding:8px 10px 10px;box-shadow:inset 0 1px 0 rgba(255,255,255,.4)}
.module.lit{box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 0 0 1px rgba(255,59,36,.45)}
.mod-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.mod-head .push{margin-left:auto}
.knobs{display:flex;gap:12px;padding-left:2px;flex-wrap:wrap}
.knob{display:flex;flex-direction:column;align-items:center;gap:4px;width:62px}
.knob .cap{width:38px;height:38px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#5b5a56,#262523 70%);border:2px solid #171615;
  box-shadow:0 3px 5px rgba(0,0,0,.45),0 0 0 4px #b0aca3,0 0 0 5px var(--edge);position:relative;cursor:ns-resize;touch-action:none}
.knob .cap i{position:absolute;left:50%;top:4px;width:3px;height:11px;margin-left:-1.5px;background:#f3efe6;border-radius:2px}
.knob em{font-style:normal;padding:1px 3px;font-size:9px;min-width:48px;text-align:center}
.layers{display:flex;flex-direction:column;gap:6px}
.layer{display:flex;align-items:center;gap:8px}
.layer .k{width:96px;justify-content:flex-start}
.pick{display:flex;align-items:center;gap:5px}
.lcdstrip{display:flex;gap:4px;background:linear-gradient(var(--lcd),var(--lcd2));border:3px solid #1d1c1b;border-radius:3px;padding:6px;
  color:var(--lcdink);font:700 12px ui-monospace,Menlo,monospace;min-height:34px;align-items:center;justify-content:center;flex-wrap:wrap}
.lcdstrip span{flex:1;text-align:center;padding:2px 4px;border-right:1px dashed rgba(30,43,11,.4);min-width:38px}
.lcdstrip span:last-child{border-right:0}
.lcdstrip span.now{background:var(--lcdink);color:var(--lcd)}
.exports{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.k.exp{position:relative;flex-direction:column;align-items:flex-start;gap:3px;padding:8px 9px 9px;min-height:58px;text-align:left;white-space:normal}
.k.exp b{font-size:10.5px;letter-spacing:.1em}
.k.exp span{font-size:9px;font-weight:500;letter-spacing:0;color:var(--ink2);line-height:1.25}
.k.exp i{position:absolute;right:7px;top:7px;font-style:normal;font:700 8.5px ui-monospace,Menlo,monospace;color:var(--red)}
.k.exp.working{opacity:.6}
.proj-name{flex:1;min-width:0}
.plist{display:flex;flex-direction:column;gap:3px;max-height:150px;overflow:auto;background:linear-gradient(var(--lcd),var(--lcd2));border:3px solid #1d1c1b;border-radius:3px;padding:5px;
  color:var(--lcdink);font:700 10px ui-monospace,Menlo,monospace}
.plist .it{display:flex;align-items:center;gap:6px;padding:2px 3px;border-bottom:1px dashed rgba(30,43,11,.35)}
.plist .it:last-child{border-bottom:0}
.plist .it span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.plist .it small{opacity:.75}
.plist .k{padding:2px 6px;font-size:8.5px;border-bottom-width:2px}
.plist .empty{opacity:.7;text-align:center;padding:6px}

.overview{display:block;width:100%;height:12px;margin:2px 0 3px;cursor:pointer;touch-action:none;border-top:1px dashed rgba(30,43,11,.3)}
.under-lcd{align-items:center}
.under-lcd .k{padding:2px 6px;font-size:8.5px}
.under-lcd.hint{margin-top:3px;justify-content:flex-end}
.mb,.sb{height:20px;padding:0;font:800 8px ui-monospace,Menlo,monospace;border-radius:2px;background:#5c5a56;color:#e6e2d8;border:1px solid #2a2927;cursor:pointer}
.mb.on{background:#ff3b24;color:#fff;box-shadow:0 0 6px rgba(255,59,36,.7)}
.sb.on{background:#f0b43c;color:#2a1a00;box-shadow:0 0 6px rgba(240,180,60,.7)}
.mb.wide,.sb.wide{width:26px;height:22px}
.lab.dim{opacity:.35}
.pad.muted{background:linear-gradient(160deg,#7a4038,#5c322c);color:#f3d6cf}
.pad.muted small,.pad.muted u{color:#f3d6cf}
.pad.soloed{box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 0 0 2px #f0b43c,0 2px 0 #2a2927}
.pad.perf{background:linear-gradient(160deg,#a5adb9,#838c99)}
.perform .perf-row{gap:14px;align-items:center;flex-wrap:nowrap}
.perform .knob{width:66px}
.k.hold{min-height:44px;line-height:1.15}
.k.hold.lit,.k.hold.on{background:#ff3b24;color:#fff;border-color:#7d1f16;box-shadow:0 0 10px rgba(255,59,36,.7)}
.stuts{display:flex;flex-direction:column;gap:5px}
.padmap{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.padmap span{text-align:center}
.padmap span.learning{background:var(--lcdink);color:var(--lcd)}
.midi-status{justify-content:space-between;font-size:10.5px;min-height:30px}
.midi-status span{flex:none;border:0;min-width:0}
.midi-last{opacity:.75}
.panel.learning [data-learn]{outline:2px dashed #f0b43c;outline-offset:2px}
.panel.learning [data-learn].target{outline:2px solid #ff3b24}

.pro-btn,.wide-btn{display:inline-flex;align-items:center;gap:5px;padding:3px 7px;border-radius:3px;background:linear-gradient(#ebe7dd,#d2cec3);border:1px solid var(--edge);border-bottom-width:2px;font-weight:900;font-size:9px;letter-spacing:.12em;color:var(--ink)}
.workspace{display:block}
.col-pads{padding:0 14px 14px;display:flex;flex-direction:column;gap:9px}
.page[data-page="sample"]{padding-bottom:9px}
.panel.wide{width:min(996px,calc(100vw - 16px));display:flex;flex-direction:column;overflow:hidden}
.panel.wide .workspace{display:grid;grid-template-columns:minmax(470px,496px) 1fr;flex:1;min-height:0;overflow:hidden}
.panel.wide .col-main{overflow-y:auto;min-height:0;border-right:1px solid #a19d94;scrollbar-width:thin;scrollbar-color:var(--edge) transparent}
.panel.wide .col-pads{padding:12px 14px 14px;overflow-y:auto;min-height:0;justify-content:flex-start}
.panel.wide .main-pads .pad{height:70px}
.panel.simple .pro{display:none!important}
.panel.simple .modes{grid-template-columns:repeat(3,1fr)}
.panel.simple .modes button{font-size:9.5px}
.panel.simple .grid{grid-template-columns:54px repeat(16,1fr)}
.panel.simple .grid .sw,.panel.simple .grid .mb,.panel.simple .grid .sb{display:none}
`;
export default CrateCSS;
