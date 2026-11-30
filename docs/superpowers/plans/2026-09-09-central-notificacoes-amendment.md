# Central de Notificações — Emenda obrigatória do plano

Esta emenda faz parte do plano `docs/superpowers/plans/2026-09-09-central-notificacoes.md` e **substitui a sequência descrita na Task 7, Steps 3 e 4**, para eliminar uma janela de perda entre o bootstrap HTTP e a conexão Socket.IO.

## Correção: bootstrap sem perder eventos e sem reproduzir backlog

O provider não deve carregar a API inteira e só depois conectar o socket. Isso deixaria uma janela em que uma notificação nova poderia ser persistida depois do GET inicial e antes da conexão Socket.IO.

A sequência obrigatória é:

1. criar/conectar o socket e registrar todos os handlers imediatamente;
2. manter `prontoParaAlertar = false` durante o bootstrap;
3. enquanto o bootstrap estiver pendente, acumular eventos `notificacao_nova` recebidos em uma fila por `id`, sem toast e sem som;
4. carregar pela API lista, resumo e preferências;
5. mesclar a lista HTTP com a fila de eventos recebidos durante o bootstrap, deduplicando por `id` e mantendo ordem por `criado_em desc`;
6. fazer um refresh HTTP silencioso imediatamente após o primeiro `connect` para fechar a janela entre a resposta HTTP e a conexão efetiva;
7. somente depois disso definir `prontoParaAlertar = true`;
8. em reconexões posteriores, executar novo refresh silencioso pela API; nunca disparar toast ou som para itens recuperados por HTTP;
9. toast e som são permitidos apenas para `notificacao_nova` recebida diretamente pelo socket quando `prontoParaAlertar === true`.

### Teste puro obrigatório

Adicionar a `comandas-lanchonete-frontend/src/lib/notifications.test.mjs`:

```js
import { mesclarNotificacoes } from './notifications.mjs';

test('bootstrap mescla HTTP e eventos concorrentes sem perder nem duplicar notificações', () => {
    const http = [
        { id: 1, criado_em: '2026-09-09T10:00:00.000Z' },
        { id: 2, criado_em: '2026-09-09T10:01:00.000Z' }
    ];
    const filaSocket = [
        { id: 2, criado_em: '2026-09-09T10:01:00.000Z' },
        { id: 3, criado_em: '2026-09-09T10:02:00.000Z' }
    ];

    assert.deepEqual(
        mesclarNotificacoes(http, filaSocket).map(item => item.id),
        [3, 2, 1]
    );
});
```

Implementar `mesclarNotificacoes(...listas)` como função pura que:

```js
export function mesclarNotificacoes(...listas) {
    const porId = new Map();
    for (const lista of listas) {
        for (const item of lista || []) {
            if (item?.id != null) porId.set(Number(item.id), item);
        }
    }
    return [...porId.values()].sort(
        (a, b) => new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime()
    );
}
```

### Critério de aceite adicional

Durante teste manual, criar uma notificação exatamente enquanto a página administrativa está carregando. Depois do bootstrap, ela deve aparecer uma única vez no estado da Central. Se ela entrou apenas pela recuperação HTTP/bootstrap, não deve tocar som nem mostrar toast.
