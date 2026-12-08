const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
app.use(express.static("public"));

const rooms = new Map();
const games = {
  quiz: [
    { type:"quiz", title:"초성 퀴즈", prompt:"ㅅㄴㅎㅅ", choices:["송년회식","사내행사","새해인사","수능시험"], answer:0, explain:"오늘 모임의 이름이죠!" },
    { type:"quiz", title:"상식 퀴즈", prompt:"대한민국의 국보 1호로 오랫동안 알려졌던 문화재는?", choices:["경복궁","숭례문","불국사","첨성대"], answer:1, explain:"숭례문입니다. 현재 국보 지정번호는 폐지되었습니다." },
    { type:"quiz", title:"넌센스 퀴즈", prompt:"세상에서 가장 뜨거운 바다는?", choices:["동해","남해","열받아","홍해"], answer:2, explain:"열받아!" },
    { type:"quiz", title:"초성 퀴즈", prompt:"ㅇㅅㅅ", choices:["이사회","인사실","영수증","일상생활"], answer:0, explain:"회사 생활과 가까운 단어!" },
    { type:"quiz", title:"일반 상식", prompt:"1년은 윤년이 아닐 때 며칠일까요?", choices:["364일","365일","366일","360일"], answer:1, explain:"평년은 365일입니다." }
  ],
  balance: [
    { type:"balance", title:"밸런스 게임", prompt:"평생 하나만 선택해야 한다면?", choices:["평생 여름만 살기","평생 겨울만 살기"] },
    { type:"balance", title:"밸런스 게임", prompt:"회식 메뉴를 고른다면?", choices:["치킨","피자"] },
    { type:"balance", title:"밸런스 게임", prompt:"업무할 때 더 중요한 것은?", choices:["빠른 실행","꼼꼼한 완성도"] },
    { type:"balance", title:"밸런스 게임", prompt:"하루의 여유가 생긴다면?", choices:["아무것도 안 하기","짧게 여행 떠나기"] }
  ],
  telepathy: [
    { type:"telepathy", title:"텔레파시", prompt:"지금 가장 먹고 싶은 야식은?", choices:["치킨","라면","피자","족발"] },
    { type:"telepathy", title:"텔레파시", prompt:"겨울 하면 가장 먼저 떠오르는 간식은?", choices:["붕어빵","호떡","어묵","군고구마"] },
    { type:"telepathy", title:"텔레파시", prompt:"연말에 가장 듣고 싶은 말은?", choices:["수고했어요","고생 끝!","내년에도 잘 부탁해요","오늘은 일찍 퇴근하세요"] }
  ],
  poll: [
    { type:"poll", title:"올해의 한마디", prompt:"올해 우리 부문을 가장 잘 표현하는 단어는?", choices:["도전","성장","협업","변화","버티기"] },
    { type:"poll", title:"연말 투표", prompt:"올해 가장 기억에 남는 순간은?", choices:["큰 프로젝트 완료","함께한 회식","새로운 업무 도전","동료의 도움","기타"] },
    { type:"poll", title:"내년의 소망", prompt:"내년에 우리 부문에 가장 필요한 것은?", choices:["여유","소통","효율","성취","웃음"] }
  ]
};

function code() { return crypto.randomBytes(3).toString("hex").toUpperCase(); }
function publicRoom(room) {
  return {
    code: room.code, hostName: room.hostName, phase: room.phase,
    players: [...room.players.values()].map(p => ({ id:p.id, name:p.name, score:p.score, online:p.online })),
    game: room.game ? { type:room.game.type, title:room.game.title, prompt:room.game.prompt, choices:room.game.choices, endsAt:room.game.endsAt, submitted:room.submissions.size } : null,
    results: room.results, round: room.round
  };
}
function emitRoom(room) { io.to(room.code).emit("room:update", publicRoom(room)); }

io.on("connection", socket => {
  socket.on("room:create", ({name}, cb) => {
    let c = code(); while (rooms.has(c)) c = code();
    const room = { code:c, hostId:socket.id, hostName:(name||"진행자").slice(0,16), players:new Map(), phase:"lobby", game:null, submissions:new Map(), results:null, round:0 };
    rooms.set(c, room); socket.join(c); socket.data.room=c; socket.data.role="host";
    cb({ok:true, code:c, room:publicRoom(room)});
  });

  socket.on("room:join", ({code:c, name}, cb) => {
    const room = rooms.get(String(c||"").toUpperCase());
    if (!room) return cb({ok:false, error:"게임방을 찾을 수 없습니다. 방 번호를 확인해주세요."});
    if (room.players.size >= 30) return cb({ok:false, error:"참가 인원이 가득 찼습니다."});
    const clean = String(name||"참가자").trim().slice(0,16) || "참가자";
    const duplicate = [...room.players.values()].some(p => p.name===clean);
    const finalName = duplicate ? `${clean}${room.players.size+1}` : clean;
    room.players.set(socket.id, {id:socket.id, name:finalName, score:0, online:true});
    socket.join(room.code); socket.data.room=room.code; socket.data.role="player";
    cb({ok:true, room:publicRoom(room), playerId:socket.id, name:finalName});
    emitRoom(room);
  });

  socket.on("game:start", ({type}, cb) => {
    const room = rooms.get(socket.data.room);
    if (!room || socket.data.role!=="host" || room.hostId!==socket.id) return cb?.({ok:false});
    if (!["quiz","balance","telepathy","poll"].includes(type)) return cb?.({ok:false});
    const pool = games[type]; const item = pool[Math.floor(Math.random()*pool.length)];
    room.round++; room.phase="playing"; room.submissions.clear(); room.results=null;
    room.game = {...item, endsAt:Date.now()+ (type==="quiz"?20000:30000)};
    emitRoom(room);
    const duration = type==="quiz" ? 20000 : 30000;
    setTimeout(() => {
      const current = rooms.get(room.code);
      if (current && current.game && current.game.roundToken===token) finishGame(current);
    }, duration);
    const token = room.game.roundToken = crypto.randomUUID();
    cb?.({ok:true});
  });

  socket.on("answer:submit", ({choice}, cb) => {
    const room = rooms.get(socket.data.room);
    if (!room || socket.data.role!=="player" || room.phase!=="playing" || !room.game) return cb?.({ok:false,error:"현재 진행 중인 게임이 없습니다."});
    if (room.submissions.has(socket.id)) return cb?.({ok:false,error:"이미 답변을 제출했습니다."});
    const player = room.players.get(socket.id);
    if (!player) return cb?.({ok:false,error:"참가자 정보를 찾을 수 없습니다."});
    if (!Number.isInteger(choice) || choice<0 || choice>=room.game.choices.length) return cb?.({ok:false,error:"선택이 올바르지 않습니다."});
    room.submissions.set(socket.id, {choice, at:Date.now()});
    cb?.({ok:true});
    io.to(room.code).emit("answer:progress", {count:room.submissions.size, total:room.players.size});
    if (room.submissions.size===room.players.size) finishGame(room);
  });

  socket.on("game:next", cb => {
    const room=rooms.get(socket.data.room);
    if (!room || socket.data.role!=="host" || room.hostId!==socket.id) return cb?.({ok:false});
    room.phase="lobby"; room.game=null; room.results=null; room.submissions.clear(); emitRoom(room); cb?.({ok:true});
  });

  socket.on("score:adjust", ({playerId,delta}, cb) => {
    const room=rooms.get(socket.data.room);
    if (!room || socket.data.role!=="host" || room.hostId!==socket.id) return cb?.({ok:false});
    const p=room.players.get(playerId); if (!p) return cb?.({ok:false});
    p.score=Math.max(0,p.score+Math.max(-5,Math.min(5,Number(delta)||0)));
    emitRoom(room); cb?.({ok:true});
  });

  socket.on("room:reset", cb => {
    const room=rooms.get(socket.data.room);
    if (!room || socket.data.role!=="host" || room.hostId!==socket.id) return cb?.({ok:false});
    room.players.forEach(p=>p.score=0); room.phase="lobby"; room.game=null; room.results=null; room.submissions.clear(); room.round=0;
    emitRoom(room); cb?.({ok:true});
  });

  socket.on("disconnect", () => {
    const c=socket.data.room, room=rooms.get(c); if (!room) return;
    if (socket.data.role==="player") { const p=room.players.get(socket.id); if(p) p.online=false; emitRoom(room); }
    if (socket.data.role==="host" && room.hostId===socket.id) {
      io.to(c).emit("host:disconnected");
      setTimeout(()=>{ if(rooms.get(c)===room && room.hostId===socket.id) rooms.delete(c); }, 10*60*1000);
    }
  });
});

function finishGame(room) {
  if (room.phase!=="playing" || !room.game) return;
  const g=room.game, entries=[...room.submissions.entries()];
  const counts = Array(g.choices.length).fill(0);
  entries.forEach(([,a])=>counts[a.choice]++);
  const awards=[];
  if (g.type==="quiz") {
    entries.filter(([,a])=>a.choice===g.answer).sort((a,b)=>a[1].at-b[1].at).forEach(([id,a],i)=>{
      const p=room.players.get(id); if(!p) return;
      const points=Math.max(1,5-i); p.score+=points; awards.push({name:p.name,points,reason:"정답"});
    });
  } else if (g.type==="telepathy") {
    const max=Math.max(0,...counts);
    entries.forEach(([id,a])=>{
      if(counts[a.choice]===max && max>1) {
        const p=room.players.get(id); if(p){p.score+=3; awards.push({name:p.name,points:3,reason:"최다 선택 일치"});}
      }
    });
  } else if (g.type==="balance") {
    entries.forEach(([id])=>{const p=room.players.get(id); if(p){p.score+=1; awards.push({name:p.name,points:1,reason:"참여"});}});
  }
  room.phase="results";
  room.results={counts, total:entries.length, awards, correct:g.type==="quiz"?g.answer:null, explain:g.explain||null,
    ranking:[...room.players.values()].sort((a,b)=>b.score-a.score).map(p=>({id:p.id,name:p.name,score:p.score}))};
  emitRoom(room);
}
server.listen(PORT, ()=>console.log(`Year-end party app listening on ${PORT}`));
