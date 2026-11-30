// @ts-check
// This TypeScript uses JSDoc so the release can execute it on Node 18.

/** @typedef {{id: number, type: string, login: string}} Reviewer */
/** @typedef {{user: Reviewer, state: string, commit_id: string, body?: string}} Review */
/** @typedef {{mode: "off" | "required", head: string, author: number,
 * standing: Review[], comments: Review[], humans: string[], excluded: string[],
 * worker: string | null, ticket: string | null}} Input */

/** @param {Input} input */
function reviewRefusal(input) {
  const { mode, head, author, standing, comments, humans, excluded, worker, ticket } = input;
  if (mode === "off") {
    const prefix = `Aiur self-review at ${head}: `;
    const attested = comments.some(review =>
      ticket && worker && review.commit_id === head && review.user.id === author &&
      review.user.login?.toLowerCase() === worker &&
      review.body?.startsWith(prefix) && review.body.slice(prefix.length).trim() !== ""
    );
    return attested ? null : "worker self-review at current head required";
  }

  const approved = standing.some(review => {
    const { id, type, login } = review.user;
    if (review.state !== "APPROVED" || review.commit_id !== head || type !== "User" ||
        !Number.isInteger(author) || id === author || typeof login !== "string") return false;
    const normalized = login.toLowerCase();
    return humans.includes(normalized) && !excluded.includes(normalized);
  });
  return approved ? null : "human approval at current head required";
}

process.stdout.write(JSON.stringify(reviewRefusal(JSON.parse(process.argv[1]))));
