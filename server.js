import express from 'express';
import {createServer} from 'http';
import {Server} from 'socket.io';
import {DatabaseSync} from 'node:sqlite';
import {randomInt} from 'crypto';

const app=express(),http=createServer(app),io=new Server(http,{cors:{origin:['https://localhost']},pingInterval:5000,pingTimeout:8000});
app.use(express.static('public'));
const db=new DatabaseSync(process.env.DB_PATH||'shops.db');
db.exec('CREATE TABLE IF NOT EXISTS shops(id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)');
const load=db.prepare('SELECT data FROM shops WHERE id=?');
const put=db.prepare('INSERT INTO shops VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated');
// name, buy, resale, repair, heavy
const CAT=[['Radio',20,55,8,0],['Lamp',15,40,5,0],['Television',60,160,25,0],['Vintage camera',45,130,20,0],['Armchair',80,230,30,1],['Wardrobe',120,340,40,1]];
const ok=(x,z)=>z<5.6?Math.abs(x)<=6.6&&z>=-4.6:Math.abs(x)<=32&&z<=38;
const HOME=[60,80,40,25,70,15,0],inHouse=a=>a.x>=11&&a.x<=21&&a.z>=11&&a.z<=21;
const stock=()=>[0,1,2].map(()=>{const k=randomInt(CAT.length),cond=randomInt(1,4)*34-2;return{k,cond,price:Math.round(CAT[k][1]*(.5+cond/100)),haggled:false,sold:false}});
const PERSON=[['Angry Angus','This price is an outrage.'],['Collector Clara','A fine piece for my collection.'],['Bargain Bruno','Surely you can do better?'],['Indecisive Ingrid','Hmm... maybe. Or maybe not.'],['VIP Valentina','Only the best, darling.'],['Impatient Ivan','Quickly, I am double-parked!']];
const newAuction=()=>{const k=randomInt(CAT.length);return{k,cond:randomInt(1,4)*34-2,rare:randomInt(6)===0,price:Math.round(CAT[k][1]*.8),bidder:null,bidderName:null,history:[],ends:Date.now()+90000}};
const norm=sh=>{sh.tokens??=20;sh.level??=1;sh.catalog??=[];sh.tickets??=0;sh.home??=[];sh.board??=[[],[]];while(sh.board.length<5)sh.board.push([]);
  const day=new Date().toISOString().slice(0,10);if(sh.missions?.day!==day)sh.missions={day,sold:0,repaired:0,delivered:0,claimed:false};return sh};
const rooms=new Map(),clean=s=>String(s||'').replace(/[<>&"']/g,'').trim().slice(0,14)||'Player';
const dist=(a,x,z)=>Math.hypot(a.x-x,a.z-z),slotPos=n=>[-4.5+(n%8)*1.3,n<8?-4.2:-1.8];
const save=r=>put.run(r.id,JSON.stringify({...r.shop,items:r.shop.items.map(i=>({...i,holders:[]})),home:(r.shop.home||[]).map(f=>({...f,by:null}))}),Date.now());
function getRoom(id){
  if(rooms.has(id))return rooms.get(id);
  const row=load.get(id);if(!row)return null;
  const r={id,shop:norm(JSON.parse(row.data)),players:new Map(),offer:null,started:false,host:null,flea:stock(),garage:stock(),auction:newAuction(),vehicle:{x:24,z:19,yaw:0,driver:null}};
  rooms.set(id,r);return r;
}
function newCode(){let c;do c=Array.from({length:6},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');while(load.get(c));return c}
const online=r=>[...r.players.values()].filter(p=>p.on);
const state=r=>({code:r.id,shop:r.shop,offer:r.offer,flea:r.flea,garage:r.garage,auction:r.auction,vehicle:r.vehicle,
  time:((Date.now()/1000)%600)/600,started:r.started,host:r.host,cat:CAT,
  players:online(r).map(({id,name,color,x,z,yaw,ready,delivery,emote})=>({id,name,color,x,z,yaw,ready,delivery:delivery||null,emote:emote||null}))});
const sync=r=>io.to(r.id).emit('state',state(r));
function release(r,pid){
  const p=r.players.get(pid);
  for(const f of r.shop.home||[])if(f.by===pid)f.by=null;
  for(const i of r.shop.items)if(i.holders.includes(pid)){
    i.holders=i.holders.filter(h=>h!==pid);
    if(!i.holders.length){i.x=p.x;i.z=p.z}
  }
}
const actions={
  home(r,p,{op,id,k,snap}){const s=r.shop,h=s.home||=[];const atStore=dist(p,24,28)<3;if(!inHouse(p)&&!(op==='buy'&&atStore))return'Go to your house or the furniture store';
    const at=()=>{const q=v=>snap?Math.round(v*2)/2:v,c=v=>Math.max(11.5,Math.min(20.5,v));return[c(q(p.x+Math.sin(p.yaw)*1.2)),c(q(p.z+Math.cos(p.yaw)*1.2))]};
    if(op==='buy'){if(!Number.isInteger(k)||HOME[k]===undefined)return'Unknown furniture';if(h.length>=30)return'The house is full';
      if(k===6){if((s.tickets||0)<5)return'You need 5 tickets';s.tickets-=5}else{if(s.money<HOME[k])return'Not enough money';s.money-=HOME[k]}
      const[x,z]=atStore?[16,16]:at();h.push({id:s.next++,k,x,z,r:0,by:null});return}
    const f=h.find(f=>f.id===id);if(!f||(f.by&&f.by!==p.id))return'Not available';
    if(op==='grab'){if(Math.hypot(p.x-f.x,p.z-f.z)>2.4||h.some(o=>o.by===p.id))return'Cannot pick that up';f.by=p.id}
    else if(op==='put'){if(f.by!==p.id)return'Pick it up first';[f.x,f.z]=at();f.by=null}
    else if(op==='rotate'){if(!f.by&&Math.hypot(p.x-f.x,p.z-f.z)>2.4)return'Too far';f.r=(f.r+1)%4}
    else if(op==='sell'){if(Math.hypot(p.x-f.x,p.z-f.z)>2.4)return'Too far';s.money+=Math.floor(HOME[f.k]/2);h.splice(h.indexOf(f),1)}},
  flea(r,p,{v,haggle}){const o=Number.isInteger(v)&&r.flea[v],s=r.shop;if(!o||o.sold)return'Sold out';const x=-6+v*6;
    if(dist(p,x,20.6)>2.4)return'Go to the stall';
    if(haggle){if(o.haggled)return'No more haggling';o.haggled=true;o.price=Math.round(o.price*(randomInt(10)<6?.8:1.1));return}
    if(s.money<o.price)return'Not enough money';if(s.items.length>=24)return'Storage is full';
    s.money-=o.price;o.sold=true;s.items.push({id:s.next++,k:o.k,cond:o.cond,box:false,x,z:20,slot:null,holders:[],rare:randomInt(8)===0})},
  arcade(r,p,{g,score}){const s=r.shop,POS=[-18,-14,-20,-12,-16],LIM=[[120,3000],[0,30],[0,10],[0,1],[4000,60000]];
    if(!Number.isInteger(g)||!POS[g]||!Number.isInteger(score)||score<LIM[g][0]||score>LIM[g][1])return'Invalid score';
    if(dist(p,POS[g],15)>2.6)return'Go to the machine';if(p.played>Date.now()-8000)return'Machine cooling down';p.played=Date.now();
    s.tickets=(s.tickets||0)+[score<350?3:1,Math.min(5,Math.floor(score/2)),Math.min(5,score),score?4:1,score<15000?4:2][g];
    norm(s);const b=s.board;b[g].push({n:p.name,score});b[g].sort((a,c)=>(g===0||g===4)?a.score-c.score:c.score-a.score);b[g]=b[g].slice(0,3)},
  buy(r,p,{k}){const c=Number.isInteger(k)?CAT[k]:null,s=r.shop;
    if(!c)return'Unknown product';if(dist(p,-6,-3)>2.5)return'Go to the computer';
    if(s.money<(r.deal?Math.round(c[1]/2):c[1]))return'Not enough money';if(s.items.length>=24)return'Storage is full';
    s.money-=r.deal?Math.round(c[1]/2):c[1];r.deal=false;s.items.push({id:s.next++,k,cond:randomInt(0,3)*34,box:true,x:-5.8+Math.random(),z:1.5+Math.random()*2,slot:null,holders:[],at:Date.now()+5000,rare:randomInt(10)===0});const it=s.items[s.items.length-1];if(it.rare&&!norm(s).catalog.includes(k))s.catalog.push(k)},
  open(r,p,{id}){const i=r.shop.items.find(i=>i.id===id);if(i?.at>Date.now())return'Still being delivered';if(!i||!i.box||dist(p,i.x,i.z)>2)return'Too far';i.box=false},
  pickup(r,p,{id}){const i=r.shop.items.find(i=>i.id===id);
    if(!i||i.box||dist(p,i.x,i.z)>2.4)return'Too far';
    if(r.shop.items.some(o=>o.holders.includes(p.id)))return'Your hands are full';
    if(i.holders.length>=(CAT[i.k][4]?2:1))return'Someone already has it';
    i.holders.push(p.id);i.slot=null;if(r.offer?.item===i.id)r.offer=null},
  drop(r,p){const i=r.shop.items.find(i=>i.holders.includes(p.id));if(!i)return;
    release(r,p.id);if(i.holders.length)return;
    for(let n=0;n<r.shop.slots;n++){const[x,z]=slotPos(n);
      if(dist(p,x,z)<1.7&&!r.shop.items.some(o=>o.slot===n)){i.slot=n;i.x=x;i.z=z;break}}},
  repair(r,p){const i=r.shop.items.find(i=>!i.box&&!i.holders.length&&i.cond<100&&dist(i,6,3)<2.2);
    if(!i||dist(p,6,3)>2.4)return'Put a damaged item by the repair table';
    const cost=CAT[i.k][3];if(r.shop.money<cost)return'Not enough money';
    r.shop.money-=cost;i.cond=Math.min(100,i.cond+(r.shop.tools?67:34));norm(r.shop).missions.repaired++},
  answer(r,p,m){const how=m.how;const o=r.offer,s=r.shop;if(!o)return'No customer';if(dist(p,0,3.5)>2.6)return'Go to the register';
    if(how==='haggle'){if(o.haggled)return'Already negotiated';o.haggled=true;const big=m.ask==='big';
      if(randomInt(100)<(big?35:75))o.amount=Math.round(o.amount*(big?1.3:1.1));else{r.offer=null;return'The customer walked out'}return}
    if(how==='accept'){s.money+=o.amount;s.sales++;norm(s).missions.sold++;const day=new Date().toISOString().slice(0,10);if(s.day!==day){s.day=day;s.today=0}
      if(++s.today===3){s.money+=75;io.to(r.id).emit('news','Daily goal done: +$75 bonus!')}s.items=s.items.filter(i=>i.id!==o.item)}
    r.offer=null},
  upgrade(r,p,{what}){const s=r.shop;
    if(what==='shelf'){if(s.slots>=16)return'All shelves built';if(s.money<150)return'You need $150';s.money-=150;s.slots+=4}
    else if(what==='decor'){if(s.decor)return'Already decorated';if(s.money<120)return'You need $120';s.money-=120;s.decor=true}
    else if(what==='tools'){if(s.tools)return'Already owned';if(s.money<200)return'You need $200';s.money-=200;s.tools=true}
    else if(what==='level'){norm(s);if(s.level>=6)return'Shop is max level';const c=s.level*250;if(s.money<c)return'You need $'+c;s.money-=c;s.level++;s.slots=Math.min(16,s.slots+2)}}
  ,
  mystery(r,p){const s=norm(r.shop);if(dist(p,-24,16)>3)return'Go to the storage warehouse';
    if(s.money<50)return'You need $50';if(s.items.length>=24)return'Storage is full';s.money-=50;
    const roll=randomInt(100),k=randomInt(CAT.length),rare=roll>=90,cond=roll<25?0:roll<70?34:roll<90?68:100;
    s.items.push({id:s.next++,k,cond,box:false,x:p.x,z:p.z,slot:null,holders:[],rare});
    if(rare&&!s.catalog.includes(k))s.catalog.push(k);
    return{result:`Mystery box: ${CAT[k][0]} (${cond}%${rare?', LEGENDARY':''})`}},
  casino(r,p,{game}){const s=norm(r.shop);if(dist(p,-16,28)>3.4)return'Go to the virtual casino';
    if(!['spin','wheel','dice'].includes(game))return'Unknown game';if(s.tokens<5)return'Out of tokens (earn more from deliveries)';
    s.tokens-=5;const roll=randomInt(100);let win=0;
    if(game==='spin')win=roll<50?0:roll<80?5:roll<95?10:25;
    if(game==='wheel')win=roll<40?0:roll<75?5:roll<95?12:30;
    if(game==='dice')win=roll<55?0:roll<85?6:roll<97?12:20;
    s.tokens+=win;return{result:win?`You won ${win} tokens!`:'No win this time',tokens:s.tokens}},
  auctionBid(r,p){const s=norm(r.shop),a=r.auction;if(dist(p,16,28)>3.4)return'Go to the auction house';
    if(a.bidder===p.id)return'You are already the highest bidder';
    const next=a.price+10;if(s.money<next)return'Not enough money for $'+next;
    a.price=next;a.bidder=p.id;a.bidderName=p.name;a.ends=Math.max(a.ends,Date.now()+20000);
    a.history.push({n:p.name,amount:next});a.history=a.history.slice(-6);
    io.to(r.id).emit('news',`${p.name} bid $${next} at the auction!`);return{result:'Bid placed: $'+next}},
  garage(r,p,{v,haggle}){const o=Number.isInteger(v)&&r.garage[v],s=norm(r.shop);if(!o||o.sold)return'Sold out';const x=-6+v*6;
    if(dist(p,x,29)>2.6)return'Go to the garage sale';
    if(haggle){if(o.haggled)return'No more haggling';o.haggled=true;o.price=Math.round(o.price*(randomInt(10)<6?.75:1.15));return}
    if(s.money<o.price)return'Not enough money';if(s.items.length>=24)return'Storage is full';
    s.money-=o.price;o.sold=true;const rare=randomInt(6)===0;
    s.items.push({id:s.next++,k:o.k,cond:o.cond,box:false,x,z:28.4,slot:null,holders:[],rare});
    if(rare&&!s.catalog.includes(o.k))s.catalog.push(o.k)},
  delivery(r,p){const s=norm(r.shop);
    if(!p.delivery){if(dist(p,24,16)>3.4)return'Go to the delivery garage';
      const T=[['your house',16,13],['the flea market',0,20.6],['the arcade',-16,14],['the town fountain',0,13.6],['the auction house',16,25.5]];
      const t=T[randomInt(T.length)];p.delivery={name:t[0],x:t[1],z:t[2],reward:40+randomInt(5)*10};
      return{result:`Deliver the parcel to ${t[0]} for $${p.delivery.reward}`}}
    if(dist(p,p.delivery.x,p.delivery.z)>2.8)return'Deliver to '+p.delivery.name;
    const reward=p.delivery.reward;p.delivery=null;s.money+=reward;s.tokens+=5;s.missions.delivered++;
    return{result:`Delivered! +$${reward} and +5 casino tokens`}},
  vehicle(r,p,{op}){const v=r.vehicle;
    if(op==='enter'){if(v.driver&&v.driver!==p.id)return'Someone is driving';if(dist(p,v.x,v.z)>3)return'Go to the delivery van';v.driver=p.id;return{result:'You are driving. Walk controls steer the van.'}}
    if(op==='exit'){if(v.driver!==p.id)return'You are not driving';v.driver=null;return{result:'Parked the van'}}},
  mission(r,p){const s=norm(r.shop);if(dist(p,0,13.6)>3)return'Go to the town centre board';
    const m=s.missions;if(m.claimed)return'Daily missions already claimed';
    if(m.sold<3||m.repaired<1||m.delivered<1)return`Missions: sell ${m.sold}/3 · repair ${m.repaired}/1 · deliver ${m.delivered}/1`;
    m.claimed=true;s.money+=150;s.tickets+=5;return{result:'Daily missions complete: +$150, +5 tickets'}},
  emote(r,p,{e}){if(!['👋','😂','🎉','💪','🕺'].includes(e))return'Unknown emote';p.emote={e,at:Date.now()}}
};
io.on('connection',sock=>{
  let r=null,p=null;
  sock.on('enter',(m,ack)=>{
    if(typeof ack!=='function'||r)return;
    if(!['token','name','code'].every(f=>m?.[f]==null||typeof m[f]==='string'))return ack({error:'Bad request'});
    const token=String(m?.token||'');if(token.length<16)return ack({error:'Bad session'});
    let room;
    if(m.create){const id=newCode();put.run(id,JSON.stringify({money:250,slots:8,tools:false,sales:0,next:1,items:[]}),Date.now());room=getRoom(id)}
    else room=getRoom(String(m.code||'').toUpperCase());
    if(!room)return ack({error:'Shop not found'});
    let pl=[...room.players.values()].find(q=>q.token===token);
    if(!pl?.on&&online(room).length>=4)return ack({error:'Lobby is full (4 players)'});
    if(!pl){pl={id:randomInt(1,1e9),token,x:0,z:1,yaw:0,ready:false,seen:new Set()};room.players.set(pl.id,pl)}
    const old=pl.on&&pl.sock;
    Object.assign(pl,{on:true,sock:sock.id,name:clean(m.name),color:Number(m.color)||0xff9a62,t:Date.now()});
    if(old)io.sockets.sockets.get(old)?.disconnect(true);
    r=room;p=pl;if(!online(r).some(q=>q.id===r.host))r.host=p.id;
    sock.join(r.id);ack({id:p.id,state:state(r)});sync(r);
  });
  sock.on('pos',m=>{if(!p)return;const now=Date.now(),driving=r.vehicle.driver===p.id,max=(driving?11:7)*Math.min((now-p.t)/1000,.5)+.3;
    let x=Number(m?.x),z=Number(m?.z);if(!isFinite(x)||!isFinite(z))return;
    const d=dist(p,x,z);if(d>max){x=p.x+(x-p.x)*max/d;z=p.z+(z-p.z)*max/d}
    if(ok(x,z)){p.x=x;p.z=z}else if(ok(x,p.z))p.x=x;else if(ok(p.x,z))p.z=z;p.yaw=Number(m.yaw)||0;p.t=now;
    if(driving)Object.assign(r.vehicle,{x:p.x,z:p.z,yaw:p.yaw});sock.to(r.id).volatile.emit('pos',{id:p.id,x:p.x,z:p.z,yaw:p.yaw,...(driving?{vehicle:r.vehicle}:{})});
  });
  sock.on('act',(m,ack)=>{
    if(!p||typeof ack!=='function'||!Object.hasOwn(actions,m?.type))return;
    if(p.seen.has(m.aid))return ack({});p.seen.add(m.aid);
    const out=actions[m.type](r,p,m);save(r);sync(r);ack(typeof out==='string'?{error:out}:{error:null,...out});
  });
  sock.on('ready',()=>{if(p){p.ready=!p.ready;sync(r)}});
  sock.on('start',()=>{if(p&&r.host===p.id){r.started=true;sync(r)}});
  sock.on('disconnect',()=>{
    if(!p||p.sock!==sock.id)return;
    release(r,p.id);if(r.vehicle.driver===p.id)r.vehicle.driver=null;p.delivery=null;p.on=false;p.ready=false;save(r);
    if(r.host===p.id)r.host=online(r)[0]?.id??null;
    if(online(r).length)sync(r);else rooms.delete(r.id);
  });
});
const s2=r=>(r.shop.decor?1.1:1)*(r.rush>Date.now()?1.2:1);
setInterval(()=>{for(const r of rooms.values()){r.flea=stock();r.garage=stock();sync(r)}},180000);
setInterval(()=>{for(const r of rooms.values()){const a=r.auction;if(!r.started)continue;
  if(!a.bidder&&randomInt(4)===0){a.price+=5;a.bidder='npc';a.bidderName='NPC bidder (simulated)';a.history.push({n:a.bidderName,amount:a.price});a.history=a.history.slice(-6);sync(r);continue}
  if(Date.now()<a.ends)continue;const s=norm(r.shop);
  if(a.bidder&&a.bidder!=='npc'&&s.money>=a.price&&s.items.length<24){s.money-=a.price;
    s.items.push({id:s.next++,k:a.k,cond:a.cond,box:false,x:16,z:25.5,slot:null,holders:[],rare:a.rare});
    if(a.rare&&!s.catalog.includes(a.k))s.catalog.push(a.k);
    io.to(r.id).emit('news',`${a.bidderName} won the ${CAT[a.k][0]} for $${a.price}!`)}
  else if(a.bidder&&a.bidder!=='npc')io.to(r.id).emit('news','Auction winner could not pay — item withdrawn');
  r.auction=newAuction();save(r);sync(r)}},5000);
setInterval(()=>{for(const r of rooms.values()){if(!r.started)continue;const e=randomInt(3);
  if(e===0)r.rush=Date.now()+30000;
  if(e===1)r.deal=true;
  if(e===2){const b=r.shop.items.find(i=>i.box);if(!b)continue;b.cond=0;save(r);sync(r)}
  io.to(r.id).emit('news',['Customer rush! Offers +20% for 30s','Bargain! Your next purchase is half price','A delivery arrived broken'][e]);
}},60000);
setInterval(()=>{for(const r of rooms.values()){
  if(!r.started||r.offer)continue;
  const list=r.shop.items.filter(i=>i.slot!==null);if(!list.length)continue;
  const i=list[randomInt(list.length)],c=CAT[i.k];
  const per=randomInt(PERSON.length);r.offer={item:i.id,personality:per,name:PERSON[per][0],line:PERSON[per][1],amount:Math.round(c[2]*(i.rare?2.5:1)*(s2(r))*(.35+.65*i.cond/100)*(.8+Math.random()*.4)*(per===4?1.25:per===2?.85:1))};sync(r);
}},7000);
http.listen(process.env.PORT||3000,()=>console.log('Shady Business ready'));
