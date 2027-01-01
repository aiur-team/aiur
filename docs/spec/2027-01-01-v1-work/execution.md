# Runner, recovery and message delivery

[Plan](../../plans/2027-01-01-v1-work/README.md) · [Order and roles](../../plans/2027-01-01-v1-work/order.md) · [Live queue](../../product-review/queue/README.md)

**Research specification · January 1, 2027**

## Record the actual attempt

Runner owns admission and attempt identity. The receiver independently attests to the role, task and exact start. The assigned operator on #9064 needs a current installed example and separate confirmation that no paid fallback is possible under the existing limit. Preserve one attempt through an interrupted reply. Report submission, acceptance, saved result, independent readback and exit separately.

#10406 checks a coordinated worker’s receipt. #9254 checks its message. A native record can prove delivery when the message, operation and recipient match. A read needs positive evidence of consumption. Keep acceptance and completion separate. The single-turn Runner example has no matching message record before its start. One successful session cannot currently prove both cases.

#10753 retains the interrupted pass for #10414 to observe. #10374 needs the same turn and pause request at the receiver before calling it suspended. Neither a later turn nor an unrelated response can establish that. The product question #9351 and provider option #9354 remain outside the current field exercise.

[Operator inputs](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8291719110) · [Evidence decision](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8291746839)
