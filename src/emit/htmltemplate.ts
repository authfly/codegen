// Go html/template: {{define}} blocks over the Authfly components (authfly/*.html) and UI8Kit primitives (ui8kit_render).
import type { E, N, Widget, Attrs } from "../dsl";

export function emitHtmlTemplate(w: Widget): string {
  const defs = new Map(w.props.filter((p) => p.def !== undefined).map((p) => [p.name, p.def!]));
  const snake = w.name.replace(/-/g, "_");
  const baseName = `authfly_${snake}`;
  const q = (v: string) => JSON.stringify(v);

  // Expressions evaluated with dot = ctx map {p, id, l, error, formError, ...lets, ...loopVar}
  const n2 = (n: string): string => {
    if (n === "id") return ".id";
    if (n === "error") return ".error";
    const def = defs.get(n);
    if (typeof def === "boolean") return `af_bool (af_prop .p ${q(n)} ${def})`;
    return `af_str (af_prop .p ${q(n)} ${q(String(def ?? ""))})`;
  };
  const x = (e: E): string => {
    switch (e.k) {
      case "prop": return n2(e.n);
      case "lab": return `af_lab .l ${q(e.n)}`;
      case "item": return `af_str (af_prop .${e.v ?? "pr"} ${q(e.n)})`;
      case "lit": return q(e.v);
      case "eq": return `eq (${x(e.a)}) ${q(e.v)}`;
      case "iff": return `af_iff (${x(e.c)}) (${x(e.a)}) (${x(e.b)})`;
      case "or": return e.a.k === "lab" || e.a.k === "item" ? x(e.a) : `af_or (${x(e.a)}) ${q(e.v)}`;
      case "let": return `.${e.n}`;
      case "cat": return `af_cat ${e.parts.map((p) => (p.k === "lit" ? q(p.v) : `(${x(p)})`)).join(" ")}`;
    }
  };
  const arg = (expr: string): string => (expr.startsWith('"') || (expr.startsWith("(") && expr.endsWith(")")) || !expr.includes(" ") ? expr : `(${expr})`);
  const dict = (pairs: [string, string][]): string =>
    pairs.length === 0 ? "(ui8kit_dict)" : `(ui8kit_dict ${pairs.map(([k, v]) => `${q(k)} ${arg(v)}`).join(" ")})`;
  const attrsExpr = (a: Attrs, extra: [string, string][] = []): string => {
    const entries: [string, string][] = [...Object.entries(a).map(([k, v]): [string, string] => [k, x(v)]), ...extra];
    if (entries.length === 0) return "(af_attrs)";
    return `(af_attrs ${entries.map(([k, v]) => `${q(k)} ${arg(v)}`).join(" ")})`;
  };
  const call = (name: string, pairs: [string, string][]) => `{{- af_render ${q(name)} ${dict(pairs)} -}}`;
  const skin = (...a: string[]) => `(af_skin ${a.map(q).join(" ")})`;

  const helpers: string[] = [];
  let cap = 0;
  const sub = (body: string): string => {
    const name = `${baseName}__c${++cap}`;
    helpers.push(`{{- define ${q(name)} -}}\n${body}\n{{- end -}}`);
    return `(af_render ${q(name)} .)`;
  };
  const kids = (ns: N[]): string => ns.map(node).join("");

  const node = (n: N): string => {
    switch (n.k) {
      case "head": {
        const pairs: [string, string][] = [
          ["Id", ".id"],
          ["Title", n2("title")],
          ["Lead", n2("text")],
        ];
        if (n.align) pairs.push(["Align", q(n.align)]);
        if (n.role) pairs.push(["Role", x(n.role)]);
        if (n.kids.length) pairs.push(["Extra", sub(kids(n.kids))]);
        return call("authfly_head", pairs);
      }
      case "messages":
        return call("authfly_messages", [
          ["Id", ".id"],
          ["Error", ".error"],
          ["Info", n.info ? x(n.info) : q("")],
        ]);
      case "when": {
        const el = n.els ? `{{- else -}}${kids(n.els)}` : "";
        return `{{- if ${x(n.c)} -}}${kids(n.kids)}${el}{{- end -}}`;
      }
      case "each": {
        const v = n.as ?? "pr";
        const body = kids(n.kids);
        const name = `${baseName}__c${++cap}`;
        helpers.push(`{{- define ${q(name)} -}}\n${body}\n{{- end -}}`);
        return `{{- $root := . -}}{{- range af_items (af_prop .p ${q(n.list)}) -}}{{- af_render ${q(name)} (af_with $root ${q(v)} .) -}}{{- end -}}`;
      }
      case "stack":
        return call("authfly_stack", [
          ["Gap", q(n.gap)],
          ["Attrs", attrsExpr(n.attrs)],
          ["Children", sub(kids(n.kids))],
        ]);
      case "group":
        return call("authfly_group", [
          ["Gap", q(n.gap)],
          ...(n.justify ? [["Justify", q(n.justify)] as [string, string]] : []),
          ["Children", sub(kids(n.kids))],
        ]);
      case "form":
        return call("authfly_form", [
          ["Action", n2(n.action)],
          ["Class", q(n.extra)],
          ["Attrs", attrsExpr({}, [["data-testid", q(n.testid)]])],
          ["Children", sub(kids(n.kids))],
        ]);
      case "hidden":
        return call("authfly_hidden", [
          ["Name", q(n.name)],
          ["Value", x(n.value)],
        ]);
      case "field": {
        const inputAttrs = attrsExpr({}, [
          ...(n.inputmode ? [["inputmode", q(n.inputmode)] as [string, string]] : []),
          ["autocomplete", x(n.autocomplete)],
        ]);
        const inputDict = dict([
          ["Type", x(n.type)],
          ["Name", q(n.name)],
          ...(n.required ? [["Required", "true"] as [string, string]] : []),
          ["Attrs", inputAttrs],
        ]);
        const fid = `af_cat .id ${q("-" + n.name)}`;
        const pairs: [string, string][] = [
          ["Label", x(n.label)],
          ["For", fid],
          ...(n.hint ? [["Hint", x(n.hint)] as [string, string]] : []),
          ["FormError", ".formError"],
          ["Input", inputDict],
        ];
        if (n.addon) {
          const a = n.addon;
          const on = x(a.text);
          const aid = `af_cat .id ${q("-" + a.id)}`;
          const suffixBody = `{{- if ${on} -}}${call("authfly_text", [
            ["Tag", q("span")],
            ["Class", `(af_text "muted")`.slice(1, -1)],
            ["Attrs", attrsExpr({}, [["id", aid], ["data-testid", q(a.testid)]])],
            ["Children", on],
          ])}{{- end -}}`;
          pairs.push(["Describe", `af_iff (${on}) (${aid}) ""`]);
          pairs.push(["Suffix", sub(suffixBody)]);
        }
        return call("authfly_field", pairs);
      }
      case "checkbox": {
        const cid = `af_cat .id ${q("-" + n.name)}`;
        const body = [
          `{{- ui8kit_render "checkbox" ${dict([
            ["Name", q(n.name)],
            ...(n.required ? [["Required", "true"] as [string, string]] : []),
            ["ID", cid],
            ["AriaDescribedBy", ".formError"],
            ["AriaInvalid", `af_invalid .formError`],
            ["Class", skin("checkbox")],
          ])} -}}`,
          `{{- ui8kit_render "label" ${dict([
            ["For", cid],
            ["Class", skin("label", "font-normal")],
            ["Children", x(n.label)],
          ])} -}}`,
        ].join("");
        return call("authfly_group", [
          ["Gap", q("2")],
          ["Class", q(n.extra)],
          ["Children", sub(body)],
        ]);
      }
      case "button": {
        const a = attrsExpr(n.attrs, n.testid ? [["data-testid", q(n.testid)]] : []);
        const pairs: [string, string][] = [
          ["Href", n.href ? x(n.href) : q("")],
          ["Type", n.type ? q(n.type) : q("")],
          ["Class", skin("button", n.variant, n.extra)],
          ["Attrs", a],
        ];
        if (n.kids.length === 1 && n.kids[0].k === "text") {
          pairs.push(["Children", x(n.kids[0].v)]);
        } else {
          pairs.push(["Children", sub(kids(n.kids))]);
        }
        return call("authfly_button", pairs);
      }
      case "submit":
        return call("authfly_button", [
          ["Href", q("")],
          ["Type", q("submit")],
          ["Class", skin("button", "default", "w-full")],
          ["Attrs", attrsExpr({}, [["data-testid", q(n.testid)]])],
          ["Children", x(n.label)],
        ]);
      case "link":
        return call("authfly_link", [
          ["Href", x(n.href)],
          ["Class", n.extra ? skin("link", n.extra) : skin("link")],
          ["TestId", q(n.testid)],
          ["Label", x(n.label)],
        ]);
      case "foot": {
        const body = `{{- ${x(n.lead)} -}}{{ " " }}${call("authfly_link", [
          ["Href", x(n.href)],
          ["Class", skin("link")],
          ["TestId", q(n.testid)],
          ["Label", x(n.label)],
        ])}`;
        return call("authfly_text", [
          ["Class", `af_text "muted"`],
          ["Children", sub(body)],
        ]);
      }
      case "icon":
        return call("authfly_icon", [["Name", x(n.name)]]);
      case "iconBadge":
        return call("authfly_icon_badge", [
          ["Icon", x(n.icon)],
          ["Tone", x(n.tone)],
        ]);
      case "el": {
        const cl = n.muted ? `af_text "muted"` : q(n.cls);
        const fn = n.prim === "Box" ? "authfly_box" : "authfly_text";
        const pairs: [string, string][] = [
          ["Tag", q(n.tag ?? "")],
          ["Class", cl],
          ["Attrs", attrsExpr(n.attrs)],
        ];
        if (n.kids.length === 1 && n.kids[0].k === "text") {
          pairs.push(["Children", x(n.kids[0].v)]);
        } else {
          pairs.push(["Children", sub(kids(n.kids))]);
        }
        return call(fn, pairs);
      }
      case "title":
        return call("authfly_title", [
          ["Level", String(n.level)],
          ["Id", `af_cat .id ${q("-" + n.idSuffix)}`],
          ["Title", x(n.label)],
        ]);
      case "badge":
        return call("authfly_badge", [
          ["Variant", x(n.variant)],
          ["TestId", q(n.testid ?? "")],
          ["Label", x(n.label)],
        ]);
      case "separator":
        return `{{- ui8kit_render "separator" ${dict([["Decorative", "true"], ["Class", q(n.cls)]])} -}}`;
      case "sp":
        return `{{ " " }}`;
      case "para":
        return call("authfly_text", [
          ["Class", q(n.cls)],
          ["Attrs", attrsExpr({}, [["data-testid", q(n.testid)]])],
          ["Children", x(n.v)],
        ]);
      case "text":
        return `{{- ${x(n.v)} -}}`;
    }
  };

  const body = kids(w.body);
  const bodyHelper = sub(body);
  const tid = `authfly-${w.name}`;
  const cardSkin = w.card?.extra ? skin("widgetCard", w.card.extra) : skin("widgetCard");
  const cardAttrArgs = [
    `"data-testid" ${q(tid)}`,
    ...Object.entries(w.card?.attrs ?? {}).map(([k, v]) => `${q(k)} ${arg(x(v))}`),
  ].join(" ");

  const hasError = w.props.some((p) => p.name === "error");
  const letLines = (w.lets ?? []).map((l) => {
    const expr = x(l.e).replace(/(?<=^|[ (\t])\.([a-zA-Z_]\w*)/g, "$ctx.$1");
    return `{{- $ctx = af_with $ctx ${q(l.name)} (${expr}) -}}`;
  });

  const mainCtxInit = [
    `{{- $id := af_str (af_prop . "id") -}}`,
    `{{- $l := af_prop . "labels" -}}`,
    ...(hasError ? [`{{- $error := af_str (af_prop . "error") -}}`, `{{- $formError := af_err_id $id $error -}}`] : []),
    `{{- $ctx := ui8kit_dict "p" . "id" $id "l" $l${hasError ? ' "error" $error "formError" $formError' : ""} -}}`,
    ...letLines,
  ].join("\n");

  const cardAttrsExpr = `(af_landmark $id (af_str (af_prop . "landmarkLabel")) ${cardAttrArgs.replace(/(?<=^|[ (\t])\.([a-zA-Z_]\w*)/g, "$ctx.$1")})`;

  const mainBlock = [
    `{{- define ${q(baseName)} -}}`,
    mainCtxInit,
    `{{- af_render "authfly_card" (ui8kit_dict "Class" ${cardSkin} "Attrs" ${cardAttrsExpr} "Children" ${bodyHelper.replace(" .)", " $ctx)")}) -}}`,
    `{{- end -}}`,
  ].join("\n");

  return [
    `{{- /* Code generated by authfly/codegen from specs/widgets/${w.name}.def.ts. DO NOT EDIT.`,
    ...w.doc.split("\n").map((l) => `   ${l}`),
    `*/ -}}`,
    ...helpers,
    mainBlock,
    "",
  ].join("\n");
}
