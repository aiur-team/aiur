# Hand over a ticket after a lost reply

Ada hands her ticket to Dee, and the reply never arrives. Did it work? Repeat the **same request** to find out. Starting another worker instead can put two people on one file.

This is one worked example. For setup, start with [the desk guide](README.md).

| Ticket | File | Wanted by |
| --- | --- | --- |
| 101 | `src/menu.ts` | Ada, later Dee and Eve |
| 102 | `src/menu.ts` | Ben |
| 103 | `docs/help.md` | Cy |

Two separate things protect the shared file:

- **The lease** says who may act now. It ends by itself at a fixed time. [`claim`](../src/claim.ts) takes it. [`changeHolder`](../src/transfer.ts) renews it or hands it over.
- **The lead's desk** also remembers that a checkout may hold unsaved work. That hold never ends by itself. See [`desk.mts`](desk.mts).

The desk has no handover operation. So the example runs twice, first with the lease alone and then with the desk. Every lease lasts 100 seconds. A **generation** is the number of a ticket's current lease. Each new holder gets the next one.

## The lease

| Time | What happens | Expected | Observed | Who may act on 101 |
| --- | --- | --- | --- | --- |
| 0 s | Ada takes 101 | generation 1, until 100 s | same | Ada |
| 5 s | Ben asks for 102, which needs the same file | `lost` | same | Ada |
| 6 s | Cy takes 103, another file | generation 1, until 106 s | same | Ada. Cy works on 103 |
| 20 s | Ada hands 101 to Dee. The change is saved, but the reply is lost | no answer | same | Nobody until the result is known |
| 25 s | Ada sends the same request again | generation 2, until 120 s | same | Dee |
| 30 s | Ada tries to renew generation 1 | `lost` | same | Dee |
| 120 s | Dee tries to renew, too late | `lost` | same | Nobody |
| 121 s | Eve asks with the old generation 1 | `lost` | same | Nobody |
| 121 s | Eve asks with the last generation 2 | generation 3, until 221 s | same | Eve |

### Look up the lost result

Save the whole request before you send it. After a lost reply, send it again with nothing changed, including `op`. Here `store` is the shared lease store:

```ts
changeHolder({
  repoId: 'R', workKey: '101', scopes: ['src/menu.ts'], action: 'transfer',
  holder: 'ada', nextHolder: 'dee', expectedGeneration: '1', ttlMs: 100_000,
  op: 'move-101',
}, store)
```

The repeat at 25 s did not hand over again or add time. It returned the first result, which still ended at 120 s.

| Instead of the same request | Expected | Observed |
| --- | --- | --- |
| The same handover with a new `op` | `lost`, although the first one worked | same |
| The same `op` with Eve as the next holder | `conflict` | same |

**An old answer is history.** At 120 s the same request still returned generation 2, although that lease was over. Check the current holder, generation and end time before you act. A refusal is kept, too. At 120 s Ben repeated his first request for 102 and got `lost` again, although the file was free. To ask anew, he needs a new `op`.

The handover changes the lease only. It does not stop Ada or save her edits. At 121 s the lease alone also let Eve start, although nobody had checked Dee's checkout. That check is the desk's job.

## The lead's desk

Here 101 starts with Ada again, and her lease runs out before she returns the work.

| Time | What happens | Expected | Observed | Who may act on `src/menu.ts` |
| --- | --- | --- | --- | --- |
| 0 s | The lead reserves 101 for Ada, who confirms | generation 1, until 100 s | same | Ada |
| 5 s | Ben asks for 102 | `lost` | same | Ada |
| 6 s | Cy gets 103 | generation 1, until 106 s | same | Ada |
| 100 s | The lead looks up Ada's operation | `acknowledged`, not live | same | Nobody |
| 100 s | Ben asks for 102 and Eve for 101 | both `blocked` | same | Nobody |
| 100 s | Ada's return arrives | refused | same | Nobody |
| 101 s | The lead knows that Ada stopped, but has not checked her checkout | refused, Ben still `blocked` | same | Nobody |
| 110 s | The lead has checked both and calls `reconcile` | accepted | same | Nobody yet |
| 110 s | Eve asks for 101 after generation 1 and confirms | generation 2, until 210 s | same | Eve |
| 111 s | Ben asks for 102 | `lost` | same | Eve |

`lost` means that somebody has the file now, or that the request names an old generation, the wrong holder or a lease that is over. `blocked` means that an earlier checkout is unresolved. Another lease may be in the way, too.

**The end of a lease is not a return.** It does not show that Ada stopped or that her edits are safe. The desk cannot see either and trusts the lead's word, so the lead must really check both. Use `desk.lookup(op)` to read the original delivery. Do not reserve again just to look.

## One store, one machine

All of this depends on one shared store. With a second copy of the store from 120 s, Finn asked for 101 at 121 s and got generation 3 as well. Eve already had generation 3 in the first store. Neither store can see the other. Expected and observed were the same here, too.

So keep one desk on the lead's machine. Workers elsewhere [ask the lead](README.md#check-the-assignment-from-another-machine). Never work from a copy of the journal. A lease also cannot stop a worker or a push on another machine.

The steps ran offline with the real operations. The clock, the people and the lost reply were simulated. To see similar cases, run:

```sh
node --test components/work-claims/src/transfer.test.ts components/work-claims/examples/desk.test.mts
```
