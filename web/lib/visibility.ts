export const VISIBILITIES = ["private", "link", "public"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const VISIBILITY_LABEL: Record<Visibility, string> = { private: "나만 보기", link: "링크가 있는 사람", public: "모두에게 공개" };
