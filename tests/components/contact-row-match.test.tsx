import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ContactRow } from "@/components/contact-row";
import { I18nProvider } from "@/i18n/react";
import { parse } from "@/vcard";

afterEach(cleanup);

async function renderRow(query: string, ...lines: string[]) {
  const contact = parse(
    ["BEGIN:VCARD", "VERSION:3.0", "FN:Zoe Bee", "N:Bee;Zoe;;;", ...lines, "END:VCARD", ""].join(
      "\r\n",
    ),
    "https://dav.example.org/books/a/zoe.vcf",
    '"e"',
  );
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <ContactRow book="a" contact={contact} query={query} sortBy="given" />,
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <I18nProvider>
      <RouterProvider router={router} />
    </I18nProvider>,
  );
  return screen.findByRole("link");
}

describe("search match in a row", () => {
  it("is read once and whole", async () => {
    const row = await renderRow("galerie", "EMAIL:zoe@galerie.example", "TEL:079 000 00 01");
    const name = /^\D*Bee\s*zoe@galerie\.example\s*079 000 00 01$/;
    expect(screen.getByRole("link", { name })).toBe(row);
    expect(row.querySelector("mark")?.textContent).toBe("galerie");
  });

  it("marks the whole value when the match is across separators", async () => {
    const row = await renderRow("1234", "ORG:Studio 12 34", "TEL:079 000 00 01");
    expect(row.querySelector("mark")?.textContent).toBe("Studio 12 34");
  });

  it("keeps a value with a line break on one line", async () => {
    const row = await renderRow("geneva", "ORG:Acme\\nGeneva");
    expect(row.querySelector("[aria-hidden] mark")?.parentElement?.parentElement?.textContent).toBe(
      "Acme Geneva",
    );
  });
});
