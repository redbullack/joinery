import "server-only";
import { chat, type Message } from "./ai";
import { compile, SpecError } from "./compile";
import { assemble, draftSchema, foreignEdges } from "./draft";
import { SOURCE_IDS, type Catalog, type QuerySpec } from "./spec";

const describeCatalog = (catalog: Catalog) =>
  [`## ${catalog.source} (${catalog.title}, ${catalog.engine})`,
    ...catalog.tables.map((table) => `- ${table.name}: ${table.label}. 열: ${table.columns
      .map((column) => `${column.name}(${column.label}, ${column.kind}${column.values ? `, 값: ${column.values.join("/")}` : ""})`).join(", ")}`),
    `연결: ${foreignEdges(catalog).map((edge) => `${edge.from.table}.${edge.from.column}→${edge.to.table}.${edge.to.column}`).join(", ")}`].join("\n");

/** 지금 구성을 초안 형식으로 줄여 보낸다. "지역별로 바꿔 줘" 같은 이어지는 요청을 이해하게 하기 위해서다. */
const describeCurrent = (spec: QuerySpec) => {
  const nameOf = (id: string) => spec.tables.find((table) => table.id === id)?.name;
  return JSON.stringify({
    source: spec.source,
    columns: spec.columns.map(({ table, column, aggregate, bucket }) => ({ table: nameOf(table), column, aggregate, bucket })),
    filters: spec.filters.map(({ table, column, op, value }) => ({ table: nameOf(table), column, op, value })),
    limit: spec.limit,
  });
};

const INSTRUCTIONS = `사용자의 한국어 요청을 데이터 조회 구성으로 바꾼다. 아래 카탈로그에 있는 source, 테이블, 열 이름만 쓴다.
JSON 하나만 답한다:
{"source":"...","columns":[{"table":"","column":"","aggregate":null|"count"|"count_distinct"|"sum"|"avg"|"min"|"max","bucket":null|"day"|"month"|"year"}],"filters":[{"table":"","column":"","op":"eq|neq|gt|gte|lt|lte|contains|like|is_null|not_null","value":""}],"sort":{"index":0,"direction":"asc|desc"}|null,"limit":100}
- 조인은 쓰지 않는다. 연결은 프로그램이 정한다.
- 기준이 되는 열을 먼저, 계산하는 열을 나중에 둔다. sort.index는 columns의 순서(0부터)다.
- 테이블의 건수는 그 테이블 번호 열의 count_distinct로 센다.
- 날짜 값은 YYYY-MM-DD로 쓴다. lte는 그날 끝까지 포함한다.
- like의 value에는 %와 _를 직접 넣는다. 단순히 들어 있는지는 contains를 쓴다.
- limit는 최대 1000이다.`;

export async function draftByAi(message: string, catalogs: Catalog[], current: QuerySpec): Promise<QuerySpec> {
  const messages: Message[] = [
    { role: "system", content: `${INSTRUCTIONS}\n\n오늘: ${new Date().toISOString().slice(0, 10)}\n\n${catalogs.map(describeCatalog).join("\n\n")}` },
    { role: "user", content: `현재 구성: ${describeCurrent(current)}\n\n요청: ${message}` },
  ];
  // 없는 열을 쓰거나 형식이 틀리면 무엇이 잘못됐는지 알려 주고 한 번만 다시 시킨다.
  for (let attempt = 0; ; attempt++) {
    const { content } = await chat(messages, { json: true });
    try {
      const json: unknown = JSON.parse((content ?? "").replace(/^```(?:json)?|```$/g, "").trim());
      const source = SOURCE_IDS.find((id) => id === (json as { source?: unknown } | null)?.source);
      const catalog = catalogs.find((item) => item.source === source);
      const parsed = draftSchema.safeParse(json);
      if (!catalog) throw new SpecError("source가 카탈로그에 없습니다.");
      if (!parsed.success) throw new SpecError(`형식이 맞지 않습니다: ${parsed.error.issues[0].path.join(".")} ${parsed.error.issues[0].message}`);
      const spec = assemble(parsed.data, catalog);
      compile(spec, catalog);
      return spec;
    } catch (error) {
      if (!(error instanceof SpecError || error instanceof SyntaxError)) throw error;
      if (attempt > 0) throw new SpecError("요청을 쿼리로 바꾸지 못했습니다. 보고 싶은 값과 기준을 조금 더 자세히 적어 주세요.");
      messages.push({ role: "assistant", content: content ?? "" }, { role: "user", content: `오류: ${error.message} 고쳐서 JSON만 다시 답해.` });
    }
  }
}
