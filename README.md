<p align="center"><img src="zzz.png" width="128" alt="Claudinho dormindo, a logo do zzz"></p>

# zzz

Uma IDE pessoal feita em volta do [Claude Code](https://code.claude.com/docs). Ela parece uma área de trabalho em pixel art, e cada agente é um Claudinho com uma profissão. Quando não tem trabalho, eles dormem.

![Cinco Claudinhos na mesa do zzz: um terminou, dois escrevem arquivos e dois leem](docs/equipe.jpg)

## O que dá para fazer

- **Ver quem está fazendo o quê.** Cada Claudinho mostra num balão o arquivo em que está mexendo e o quanto já andou.
- **Conversar com cada agente.** Dá para abrir os chats lado a lado e acompanhar ao vivo.
- **Aprovar pelo balão.** Quando um agente precisa de permissão, ele te chama. Você vê o antes e depois e escolhe permitir ou recusar.
- **Rodar o projeto ali mesmo.** O zzz descobre como rodar e mostra a prévia de jogos e páginas de navegador.
- **Desfazer o que o Claude mudou**, mesmo depois de fechar e abrir o app.
- **Usar o GitHub** com a sua conta: baixar, puxar, enviar e publicar.
- **Ver a pipeline do projeto.** As etapas aparecem como uma esteira, com o que passou, o que quebrou e o histórico. Peça ao Claude com `/pipeline`, que ele cria e, quando você pedir, roda. As do GitHub Actions também aparecem.
- **Conversar sem poluição.** A aba Chat mostra só as mensagens, a lista de tarefas e o que o Claude está fazendo agora, com o tempo. A aba Detalhado mostra a tela inteira do Claude Code.
- **Perguntar ao lado.** `/btw` abre uma barra para uma pergunta rápida, sem parar o Claude nem misturar com a conversa.
- **Acompanhar o limite do plano** do Claude e a hora em que ele reseta.
- E também: editor de código, terminal, busca dentro dos arquivos e visualizador de imagem, áudio e vídeo.

| Os chats, lado a lado | O pedido de permissão |
| --- | --- |
| ![Quatro janelas de chat, uma por agente](docs/chats.jpg) | ![Balão em que o Programador pede para criar um arquivo](docs/permissao.jpg) |

![Um jogo de plataforma rodando dentro do zzz](docs/jogo.jpg)

*As imagens são de um projeto de exemplo, com conversas, conta e números de demonstração.*

## Como instalar

Por enquanto, só no Windows. Foi feito e testado no Windows 11.

Você precisa de:

- [Node.js](https://nodejs.org) 22.12 ou mais novo
- [Claude Code](https://code.claude.com/docs/en/setup) e uma conta que possa usá-lo
- [Git para Windows](https://git-scm.com/download/win)

Depois, no terminal:

```
git clone https://github.com/zzzirael/zzz.git
cd zzz
npm install
npm start
```

A primeira abertura demora um pouco, porque baixa o Electron. Das próximas vezes, basta dar dois cliques em `zzz.cmd`.

## Primeiros passos

1. Escolha a pasta do seu projeto.
2. Abra **Claude** e entre na sua conta, se ele pedir.
3. Peça o que quiser. Também dá para pedir que ele crie os agentes e divida o trabalho.

| Atalho | O que faz |
| --- | --- |
| `Ctrl+P` | Abre um arquivo pelo nome |
| `Ctrl+Shift+F` | Busca dentro dos arquivos |
| `Ctrl+S` | Salva |

## Para mexer no código

- `main/`: janela, terminais, Git, GitHub e a ligação com o Claude Code
- `renderer/`: tudo que aparece na tela
- `test/`: os testes, que rodam com `npm test`

Feito com Electron, Monaco Editor, xterm.js e JavaScript puro.

## Aviso

É um projeto pessoal, sem ligação oficial com a Anthropic. O uso do Claude conta no limite da sua própria conta.
