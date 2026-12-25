import { compile, SpecError } from "@/lib/compile";
import { assemble, draftSchema, foreignEdges } from "@/lib/draft";
import type { Catalog, QuerySpec } from "@/lib/spec";
import type { Chat, Message } from "./ai";

const describeCatalog = (catalog: Catalog) =>
  [...catalog.tables.map((table) => `- ${table.name}: ${table.label}. Columns: ${table.columns
    .map((column) => `${column.name}(${column.label}, ${column.kind}${column.values ? `, values: ${column.values.join("/")}` : ""})`).join(", ")}`),
  `Links: ${foreignEdges(catalog).map((edge) => `${edge.from.table}.${edge.from.column}→${edge.to.table}.${edge.to.column}`).join(", ")}`].join("\n");

/** 지금 구성을 초안 형식으로 줄여 보낸다. "지역별로 바꿔 줘" 같은 이어지는 요청을 이해하게 하기 위해서다. */
const describeCurrent = (spec: QuerySpec) => {
  const nameOf = (id: string) => spec.tables.find((table) => table.id === id)?.name;
  return JSON.stringify({
    columns: spec.columns.map(({ table, column, aggregate, bucket }) => ({ table: nameOf(table), column, aggregate, bucket })),
    filters: spec.filters.map(({ table, column, op, value }) => ({ table: nameOf(table), column, op, value })),
    sort: spec.sort.map(({ column, direction }) => ({ index: spec.columns.findIndex((item) => item.id === column), direction })),
    limit: spec.limit,
  });
};

const INSTRUCTIONS = `Turn the user's request into a data query. The request may be in English or Korean. Use only tables and columns from the catalog below.
Answer with one JSON object only:
{"columns":[{"table":"","column":"","aggregate":null|"count"|"count_distinct"|"sum"|"avg"|"min"|"max","bucket":null|"day"|"month"|"year"}],"filters":[{"table":"","column":"","op":"eq|neq|gt|gte|lt|lte|contains|like|is_null|not_null","value":""}],"sort":[{"index":0,"direction":"asc|desc"}],"limit":100}
- Do not write joins. The program decides them. Tables that are not connected by links cannot be used together.
- Put grouping columns first and calculated columns after them. sort lists the columns to order by, first priority first, and may be empty. index is a 0-based position in columns.
- Count the rows of a table with count_distinct on its id column.
- Write dates as YYYY-MM-DD. lte includes the whole day.
- Put % and _ in the value of like yourself. Use contains for a plain substring.
- limit is at most 1000.`;

export async function draftByAi(chat: Chat, message: string, catalog: Catalog, current: QuerySpec): Promise<QuerySpec> {
  const messages: Message[] = [
    { role: "system", content: `${INSTRUCTIONS}\n\nToday: ${new Date().toISOString().slice(0, 10)}\n\n${describeCatalog(catalog)}` },
    { role: "user", content: `Current query: ${describeCurrent(current)}\n\nRequest: ${message}` },
  ];
  // 없는 열을 쓰거나 형식이 틀리면 무엇이 잘못됐는지 알려 주고 한 번만 다시 시킨다.
  for (let attempt = 0; ; attempt++) {
    const { content } = await chat(messages, { json: true });
    try {
      const parsed = draftSchema.safeParse(JSON.parse((content ?? "").replace(/^```(?:json)?|```$/g, "").trim()));
      if (!parsed.success) throw new SpecError(`Wrong format: ${parsed.error.issues[0].path.join(".")} ${parsed.error.issues[0].message}`);
      const spec = assemble(parsed.data, catalog);
      compile(spec, catalog);
      return spec;
    } catch (error) {
      if (!(error instanceof SpecError || error instanceof SyntaxError)) throw error;
      if (attempt > 0) throw new SpecError("That request could not be turned into a query. Try describing the value and the grouping in more detail.");
      messages.push({ role: "assistant", content: content ?? "" }, { role: "user", content: `Error: ${error.message} Fix it and answer with JSON only.` });
    }
  }
}
