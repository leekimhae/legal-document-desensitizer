export function wb05ReplyBudgetMs(action){return /^release\.(?:plan|publish|sign)$/u.test(action)?900_000:300_000;}
