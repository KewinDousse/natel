import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CheckIcon } from "@/components/ui/icons";

afterEach(cleanup);

it("keeps its size when given a class that sets none", () => {
  const { container } = render(<CheckIcon className="text-success" />);
  expect(container.querySelector("svg")?.classList).toContain("size-4");
});

it("takes the size it is given", () => {
  const { container } = render(<CheckIcon className="size-5" />);
  const classes = container.querySelector("svg")?.classList;
  expect(classes).toContain("size-5");
  expect(classes).not.toContain("size-4");
});
