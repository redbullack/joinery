/**
 * AI를 더 부를 수 없는 이유. you, visitors, site는 이 사이트가 정한 하루 횟수이고, service와 busy는 AI 서비스(Gemini 등)가 거절한 것이다.
 * resetsAt은 언제 풀리는지 아는 경우에만 있다.
 */
export type AiLimit = { reason: "you" | "visitors" | "site" | "service" | "busy"; canSignIn?: boolean; resetsAt?: string };

const REASONS: Record<AiLimit["reason"], string> = {
  you: "You have used all of your AI requests for today.",
  visitors: "Visitors who are not signed in have used all of their AI requests for today.",
  site: "This site has used all of its AI requests for today.",
  service: "The AI service has reached its free limit.",
  busy: "The AI service is receiving too many requests. Try again in a minute.",
};
export const describeLimit = ({ reason }: AiLimit) => REASONS[reason];

/** Gemini의 하루 한도처럼 태평양 시간 자정에 새로 시작한다. */
const pacific = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });
export const pacificDay = (date = new Date()) => pacific.format(date);

const HOUR = 3_600_000;
/** 서머타임이 있어 시차를 정해 두지 않고, 날짜가 바뀌는 정각을 찾는다. */
export function nextReset(now = new Date()): string {
  let next = Math.floor(now.getTime() / HOUR) * HOUR + HOUR;
  while (pacificDay(new Date(next)) === pacificDay(now)) next += HOUR;
  return new Date(next).toISOString();
}
