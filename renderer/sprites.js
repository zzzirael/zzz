// Todo agente é o bichinho do Claude; a profissão põe chapéu, acessório e objeto por cima.
// O corpo ocupa x 0 a 15 e y 2 a 14. Cada peça é [x, y, linhas].
const CORPO = ['..BBBBBBBBBBBB..', '..BBBBBBBBBBBB..', '..BBBBBBBBBBBB..', '..BBBEBBBBEBBB..', '..BBBEBBBBEBBB..', 'BBBBBBBBBBBBBBBB', 'BBBBBBBBBBBBBBBB',
  '..BBBBBBBBBBBB..', '..BBBBBBBBBBBB..', '..BBBBBBBBBBBB..', '..B.B......B.B..', '..B.B......B.B..', '..B.B......B.B..'];
const LARANJA = '#d97757';
const TINTA = {
  r: '#e5484d', y: '#f2c14e', b: '#5b9be0', d: '#3a5fa8', c: '#8fdcec', n: '#8a5a3b', t: '#c9a06c', g: '#6fbf5a', w: '#f4efe3', s: '#aeb8c4', k: '#4b5568', e: '#1b1a22', v: '#9a6fd0', p: '#f08fb0',
};
const FONE = c => [[2, 0, ['.kkkkkkkkkk.', 'k..........k']], [0, 2, ['.k............k.', `${c}${c}............${c}${c}`, `${c}${c}............${c}${c}`, `${c}${c}............${c}${c}`]]];

// As palavras servem para adivinhar a profissão pelo nome e pela descrição do agente.
const JOBS = {
  lider: { nome: 'Líder', cor: '#f2c14e', faz: 'Planeja o trabalho, divide em tarefas e confere se tudo se encaixa', como: 'Comece pelo objetivo e divida em tarefas pequenas, na ordem certa. Diga quem faz cada uma. Não edite arquivos.', words: /lider|chefe|planej|gerente|coorden|organiza|tarefas|arquitet|\bplan\b|manager/g,
    chapeu: [[3, -1, ['y...yy...y', 'yy.yyyy.yy', 'yyryybyyry']]], objeto: [16, 5, ['.sss.', 'nwwwn', 'ngkkn', 'nwwwn', 'ngkkn', 'nnnnn']] },
  design: { nome: 'Game designer', cor: '#6fbf5a', faz: 'Define regras, mecânicas, dificuldade e equilíbrio do jogo', como: 'Pense no que é divertido para quem joga. Descreva cada mecânica com números claros e fáceis de ajustar.', words: /game design|mecanic|regras|balance|equilibr|dificuldade|gameplay|jogabilidade|divert/g,
    chapeu: [[3, 0, ['..gggggg..', '.gggwwggg.', 'gggggggggg']], [12, 2, ['gggg']]], objeto: [16, 8, ['.ssss.', 'skssrs', 'ssssss', 's....s']] },
  codigo: { nome: 'Programador', cor: '#5b9be0', faz: 'Escreve e organiza o código e os sistemas do projeto', como: 'Siga o estilo do código que já existe. Faça mudanças pequenas e explique o que mudou.', words: /codig|program|script|\blua\b|sistema|backend|logica|\bcode|coder|\bdev\b|desenvolv/g,
    rosto: [[4, 4, ['www..www', 'w.wwww.w', 'w.w..w.w', 'www..www']]], objeto: [15, 8, ['kkkkkk', 'kegeek', 'keegek', 'kkkkkk', 'ssssss']] },
  arte: { nome: 'Artista', cor: '#e5484d', faz: 'Faz a arte do jogo: sprites, texturas, ícones e cenários', como: 'Mantenha a mesma paleta e o mesmo estilo em tudo. Salve com nomes claros na pasta de imagens.', words: /artista|\barte|grafic|desenh|sprite|imagem|textur|pixel|ilustra|icone|\bart\b|graphic/g,
    chapeu: [[3, -1, ['.....r.....', '..rrrrrrr..', '.rrrrrrrrrr', 'rrrrrrrrrr.']]], objeto: [16, 6, ['.www.', 'wrwyw', 'wwwww', 'wbwgw', '.ww..']] },
  animacao: { nome: 'Animador', cor: '#aeb8c4', faz: 'Cria as animações de personagens, objetos e cenas', como: 'Cuide do peso e do ritmo do movimento. Diga a duração e os quadros de cada animação.', words: /anima|movimento|quadros|cutscene|cinematic|\brig/g,
    chapeu: [[3, 0, ['.kkkkkkkk.', 'kkkkkkkkkk', 'ssssssssss']]], objeto: [15, 5, ['wkwkwk', 'kwkwkw', 'kkkkkk', 'kwwwwk', 'kwwwwk', 'kkkkkk']] },
  modelo: { nome: 'Modelador 3D', cor: '#8fdcec', faz: 'Cria e ajusta modelos 3D, materiais e proporções', como: 'Use poucos polígonos e mantenha a escala igual entre os modelos. Dê nome a cada peça.', words: /3d|modela|modelos?\b|malha|mesh|blender|voxel|material/g,
    rosto: [[1, 4, ['kkkkkkkkkkkkkk', '..kccccccccck.', '..kccccccccck.', '..kkkkkkkkkkk.']]], objeto: [15, 6, ['..cc..', '.cccc.', 'bbccdd', 'bbbddd', '.bbdd.', '..bd..']] },
  mapa: { nome: 'Mapas', cor: '#c9a06c', faz: 'Constrói mapas, fases e cenários do mundo do jogo', como: 'Deixe claro por onde o jogador deve ir. Espalhe pontos de interesse e evite áreas vazias.', words: /mapa|\bfases?\b|cenario|mundo|nivel|niveis|level|terreno|terrain|world|constru|explor/g,
    chapeu: [[4, -1, ['.tttttt.', 'tttttttt', 'nnnnnnnn']], [0, 2, ['tttttttttttttttt']]], objeto: [16, 6, ['wwwww', 'wgwrw', 'wrgrw', 'wwrgw', 'wwwww']] },
  interface: { nome: 'Interface', cor: '#9a6fd0', faz: 'Cria menus, botões, telas e tudo que o jogador lê e clica', como: 'Deixe tudo legível no celular e no computador. Use poucos elementos e o mesmo espaçamento.', words: /interface|\bui\b|\bux\b|\bhud\b|menus?\b|botao|botoes|\btelas?\b|layout|frontend|\bcss\b/g,
    chapeu: [[3, -2, ['....ww....', '..vvvvvv..', '.vvvvvvvv.', 'vvvvvvvvvv', 'wwwwwwwwww']]], objeto: [15, 6, ['kkkkkk', 'krygkk', 'wwwwww', 'wbbwgw', 'wwwwww']] },
  efeitos: { nome: 'Efeitos visuais', cor: '#b48be6', faz: 'Cria partículas, luzes, explosões e brilhos', como: 'Capriche no impacto, mas mantenha leve. Todo efeito deve poder ser desligado.', words: /efeitos? visua|\bvfx\b|particula|explos|brilho|shader|\bluz|\bluzes|iluminac|magia/g,
    chapeu: [[3, -5, ['.....vv...', '....vvv...', '...vvvv...', '...vyvvv..', '..vvvvvv..', '..vvvvyvv.', '.yyyyyyyy.']], [1, 2, ['vvvvvvvvvvvvvv']]], objeto: [16, 4, ['..y..', '.yyy.', 'yyyyy', '.yyy.', '..n..', '..n..', '..n..']] },
  som: { nome: 'Som', cor: '#f08fb0', faz: 'Cuida de músicas, efeitos sonoros e volume', como: 'Mantenha o volume parecido entre os sons. Evite repetição que canse.', words: /\bsom\b|\bsons\b|sonor|audio|music|trilha|sound|\bvoz/g,
    chapeu: FONE('p'), objeto: [17, 5, ['.yyyy', '.y..y', '.y..y', 'yy.yy', 'yy.yy']] },
  historia: { nome: 'Roteirista', cor: '#c98a5e', faz: 'Escreve a história, os personagens, as missões e os diálogos', como: 'Escreva falas curtas e naturais. Mantenha uma lista de personagens e fatos para não se contradizer.', words: /histor|roteir|narrat|dialog|\blore\b|missoes|missao|quests?\b|escrev|escrit|story|writ/g,
    chapeu: [[10, -4, ['...ww', '..www', '.wwsw', '.wsw.', '.sw..', '.s...']]], rosto: [[4, 4, ['yyy..yyy', 'y.yyyy.y', 'y.y..y.y', 'yyy..yyy']]], objeto: [16, 7, ['nnnnn', 'nwwwn', 'nwkwn', 'nwwwn', 'nnnnn']] },
  inimigos: { nome: 'Inimigos e NPCs', cor: '#a4d65e', faz: 'Cria o comportamento de inimigos, chefões e personagens do jogo', como: 'Faça comportamentos fáceis de entender e de vencer com prática. Deixe os valores ajustáveis.', words: /inimig|\bnpcs?\b|chefao|chefoes|\bboss|monstr|comportamento|pathfind|enem/g,
    chapeu: [[2, -1, ['w..........w', 'ww........ww', '.ww......ww.']]], objeto: [16, 6, ['.ggg.', 'ggggg', 'gegeg', 'ggggg', 'g.g.g']] },
  servidor: { nome: 'Multiplayer', cor: '#58b5b0', faz: 'Cuida do servidor, da rede e do que os jogadores compartilham', como: 'O servidor decide tudo que importa. Nunca confie em valores enviados pelo jogador.', words: /servidor|server|multiplayer|\bredes?\b|network|remote|online|\bapi\b|conex/g,
    chapeu: FONE('g'), rosto: [[1, 6, ['k', 'k', 'kkkk']]], objeto: [15, 6, ['ssssss', 'sgsrks', 'ssssss', 'sgskks', 'ssssss', 'sgskks', 'ssssss']] },
  dados: { nome: 'Dados', cor: '#6d8fd6', faz: 'Cuida do salvamento, do inventário e do banco de dados', como: 'Nunca perca o progresso do jogador. Trate falhas ao salvar e dados antigos.', words: /\bdados?\b|salva|\bsave|banco|database|datastore|inventari|\bsql\b|progresso/g,
    chapeu: [[2, 2, ['gggggggggggg', 'gggggggggggg']], [1, 4, ['gg..........gg']]], objeto: [16, 7, ['bbbbb', 'bwwwb', 'bwwwb', 'bbbbb', 'bbssb']] },
  loja: { nome: 'Loja', cor: '#e0b13c', faz: 'Cuida da loja, das moedas, dos preços e das recompensas', como: 'Mostre sempre o preço antes da compra. Nada de pegadinhas, e confira cada compra no servidor.', words: /\bloja|moeda|economia|preco|monetiz|venda|recompensa|gamepass|robux|shop|compras/g,
    chapeu: [[4, -4, ['kkkkkkkk', 'kkkkkkkk', 'kkkkkkkk', 'kkkkkkkk', 'rrrrrrrr']], [1, 1, ['kkkkkkkkkkkkkk']]], objeto: [16, 6, ['.yyy.', 'yywyy', 'ywyyy', 'yywyy', '.yyy.']] },
  teste: { nome: 'Caça-bugs', cor: '#b98a5a', faz: 'Testa tudo, encontra bugs e explica como repetir cada um', como: 'Tente quebrar o jogo. Para cada bug, escreva os passos, o que aconteceu e o que deveria acontecer.', words: /test|\bqa\b|\bbugs?\b|\berros?\b|revis|valida|review|verific|debug|corrig/g,
    chapeu: [[3, -1, ['...tttt...', '.tttttttt.', 'tttttttttt']], [1, 2, ['nnnnnnnnnnnnnn']]], objeto: [16, 5, ['.sss.', 'scwcs', 'scccs', '.sss.', '...nn', '....n']] },
  desempenho: { nome: 'Desempenho', cor: '#f0803c', faz: 'Deixa o projeto leve e rápido, sem travar', como: 'Meça antes e depois de mexer. Comece pelo que pesa mais e não mude o comportamento.', words: /desempenho|otimiz|performance|\bfps\b|\blag\b|trava|rapid|\bleve\b|optimi/g,
    chapeu: [[2, 0, ['..rrrrrrrr..', '.rrrrwwrrrr.', 'rrrrrwwrrrrr', 'rrrrrwwrrrrr']], [1, 4, ['rr..........rr', 'rr..........rr']]], objeto: [16, 5, ['...yy', '..yy.', '.yyyy', '..yy.', '.yy..', '.y...']] },
  seguranca: { nome: 'Segurança', cor: '#93a3b8', faz: 'Protege contra trapaças, invasões e vazamento de dados', como: 'Procure por onde alguém poderia trapacear. Explique o risco e proponha a correção mais simples.', words: /seguranc|trapac|cheat|exploits?\b|hack|protec|proteg|security|invas/g,
    chapeu: [[6, -3, ['.rrr', 'rrrr', '.rr.']], [2, 0, ['..ssssssss..', '.ssssssssss.', 'ssssssssssss', 'ssskkkkkksss']], [2, 4, ['ss........ss', 'ss........ss', 'ss........ss']]], objeto: [16, 6, ['bbbbb', 'bbwbb', 'bwwwb', 'bbwbb', '.bbb.', '..b..']] },
  pesquisa: { nome: 'Pesquisador', cor: '#7f9be0', faz: 'Pesquisa referências, documentação e soluções', como: 'Diga de onde tirou cada informação e separe fato de opinião. Termine com uma recomendação.', words: /pesquis|procur|buscar|analis|research|search|referenc|estud/g,
    chapeu: [[1, 0, ['kkkkkkkkkkkkkk', '...kkkkkkkk..y', '...kkkkkkkk..y', '.............y']]], objeto: [16, 7, ['ddddd', 'dyyyd', 'ddddd', 'ddddd', 'wwwww']] },
  traducao: { nome: 'Tradutor', cor: '#4fb0a0', faz: 'Traduz textos do projeto e adapta para cada idioma', como: 'Traduza o sentido, não palavra por palavra. Mantenha os textos curtos para caber na tela.', words: /tradu|idioma|lingua|localiza|translat|ingles|espanhol/g,
    rosto: [[4, 8, ['.nn..nn.', 'nnnnnnnn', 'n......n']]], chapeu: [[4, 0, ['.dddddd.', 'dddddddd', 'yyyyyyyy']]], objeto: [16, 6, ['.bbb.', 'bggbb', 'bbggb', 'bgbbb', '.bbb.']] },
  divulgacao: { nome: 'Divulgação', cor: '#ef6f8e', faz: 'Cria descrição, anúncios e posts para divulgar o projeto', como: 'Mostre logo o que é divertido. Use frases curtas e não prometa o que não existe.', words: /divulg|marketing|anuncio|\bposts?\b|redes sociais|propaganda|trailer|comunidade|instagram|tiktok/g,
    rosto: [[3, 5, ['eeeeeeeeee', '.eee..eee.']]], objeto: [16, 5, ['.....w', '...rrw', 'srrrrw', 'srrrrw', '...rrw', '.s...w']] },
  lancamento: { nome: 'Lançamento', cor: '#d5dde6', faz: 'Prepara versões, publica e cuida do Git', como: 'Confira os testes antes de publicar. Pergunte antes de enviar qualquer coisa para fora do computador.', words: /lanca|public|deploy|release|\bgit|versao|versoes|\bbuild|empacot/g,
    chapeu: [[0, -1, ['...wwwwwwwwww...', '.ww..........ww.']], [0, 1, ['w..............w', 'w..............w', 'w..............w', 'w..............w', 'w..............w', 'w..............w']], [1, 9, ['wwwwwwwwwwwwww']]], objeto: [17, 4, ['..r..', '.www.', '.wbw.', '.www.', 'rwwwr', '.yyy.', '..y..']] },
};

const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-_]/g, ' ');
const hits = (text, words) => (text.match(words) || []).length;

export function guessSprite(name, description = '') {
  const n = plain(name), d = plain(description);
  let best = '', top = 0;
  // O nome diz mais que a descrição, então pesa mais.
  for (const [id, j] of Object.entries(JOBS)) {
    const score = hits(n, j.words) * 4 + hits(d, j.words);
    if (score > top) { top = score; best = id; }
  }
  return { oficio: best };
}

// A cor do cartão vem da profissão, para diferenciar os agentes mesmo com todos laranja.
export const spriteColor = s => s.cor || JOBS[s.oficio]?.cor || LARANJA;

const rects = (x0, y0, rows, color) => rows.map((row, y) => {
  let out = '';
  for (let x = 0; x < row.length;) {
    let w = 1;
    while (row[x + w] === row[x]) w++;
    if (row[x] !== '.') out += `<rect x="${x0 + x}" y="${y0 + y}" width="${w}" height="1" fill="${color(row[x])}"/>`;
    x += w;
  }
  return out;
}).join('');

export const pixels = (x, y, rows) => rects(x, y, rows, c => TINTA[c]);

export function drawSprite(s, size = 60) {
  const job = JOBS[s.oficio] || {}, skin = s.cor || LARANJA;
  const ink = c => TINTA[c];
  const only = c => rects(0, 2, CORPO.map(r => r.replace(/[BE]/g, x => (x === c ? c : '.'))), () => (c === 'E' ? TINTA.e : skin));
  const pieces = list => (list || []).map(p => rects(...p, ink)).join('');
  const lid = rects(0, 2, CORPO.map(r => r.replace(/B/g, '.')), () => skin) + rects(4, 6, ['ee....ee'], () => '#4a1f12');
  return `<svg class="bicho" width="${size * 1.1}" height="${size}" viewBox="0 -5 22 20" shape-rendering="crispEdges" aria-hidden="true">`
    + `<g class="corpo">${only('B')}${rects(0, 2, CORPO.map(r => r.replace(/[^E]/g, '.')), () => skin)}<g class="olho">${only('E')}</g><g class="palpebra">${lid}</g>${pieces(job.rosto)}${pieces(job.chapeu)}</g>`
    + `<g class="objeto">${job.objeto ? rects(...job.objeto, ink) : ''}</g></svg>`;
}

// A logo: o bichinho dormindo, com os z subindo.
const SONO = ['..BBBBBBBBBB..', '..BBBBBBBBBB..', '..BBBBBBBBBB..', '..BEEBBBBEEB..', 'BBBBBBBBBBBBBB', 'BBBBBBBBBBBBBB', '..BBBBBBBBBB..', '..B.B....B.B..'];
export function drawLogo(size = 64) {
  const z = (x, y, n) => `<g class="ze">${rects(x, y, Array.from({ length: n }, (_, i) => (i === 0 || i === n - 1 ? 'y'.repeat(n) : `${'.'.repeat(n - 1 - i)}y`)), c => TINTA[c])}</g>`;
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 20 20" shape-rendering="crispEdges" role="img" aria-label="zzz"><g class="corpo">${rects(1, 10, SONO, c => (c === 'E' ? '#4a1f12' : LARANJA))}</g>${z(11, 6, 3)}${z(15, 0, 5)}</svg>`;
}

export const OFICIOS = Object.entries(JOBS).map(([id, j]) => ({ id, nome: j.nome, cor: j.cor, faz: j.faz, como: j.como }));
