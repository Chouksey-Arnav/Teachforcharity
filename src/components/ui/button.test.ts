import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

const html = (props: Parameters<typeof Button>[0]) => renderToStaticMarkup(createElement(Button, props, "Book it"));

describe("Button", () => {
  it("can't be pressed again while it's working, whatever else is passed", () => {
    expect(html({ pending: true })).toMatch(/<button[^>]* disabled=""/);
    expect(html({ pending: true, disabled: false })).toMatch(/<button[^>]* disabled=""/);
    expect(html({ pending: false, disabled: true })).toMatch(/<button[^>]* disabled=""/);
    expect(html({ pending: false, disabled: false })).not.toMatch(/<button[^>]* disabled=""/);
  });
});
