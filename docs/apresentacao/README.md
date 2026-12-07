# Deck da apresentação final (09/12/2026)

Fontes do deck de slides da apresentação de Engenharia de Software, no formato do tipo de artefato **Slides** do claude.ai. A versão publicada pelo Bruno é https://claude.ai/artifact/Egx5NPqoKE3koDhC45cVQC. Este diretório existe para que qualquer um da dupla publique uma cópia pela própria conta.

## Estrutura

```
project/
  deck.json        título, ordem dos slides, seções e fontes (Google Fonts)
  deck.css         estilos compartilhados, com os tokens de docs/design-system.md
  slides/<id>.html um slide por arquivo: <section> 1920×1080 + <aside> com as notas do apresentador
```

- A ordem dos slides é a lista `order` do `deck.json`. Para mover um slide, mude só essa lista.
- Cada slide tem notas em `<aside>`, com o tempo e a fala. Os itens marcados **CONFERIR** precisam ser checados antes de apresentar.
- Os slides usam as classes do `deck.css` (`.card`, `.grid3`, `.code` etc.), sem cores ou fontes fora de `docs/design-system.md`.

## Publicar uma cópia pelo seu Claude

Peça ao seu Claude algo como:

> Publique um artefato do tipo Slides a partir de `docs/apresentacao/project/`, com o título "Shavey — apresentação final de Engenharia de Software". Suba `docs/brand/shavey-simbolo-negativo.svg` como asset e troque o `src="/_blob/..."` de `cover.html` e `obrigado.html` pelo endereço do asset novo.

A troca do símbolo é necessária porque `/_blob/c304d1ccf5dba19c4d884546624d29f4` é um asset da conta do Bruno e não deve valer em outra conta.

## Mantendo as cópias em sincronia

Cada conta tem o próprio artefato, então as versões podem divergir. Combine qual é a oficial e faça as mudanças por PR neste diretório antes de republicar.
