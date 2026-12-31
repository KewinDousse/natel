import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ErrorNotice } from "@/components/ui/error-notice";

afterEach(cleanup);

it("announces the message in red, without the caller asking for it", () => {
  render(<ErrorNotice>Network error</ErrorNotice>);

  const alert = screen.getByRole("alert");
  expect(alert.textContent).toBe("Network error");
  expect(alert.className).toContain("text-destructive");
});

it("shows the title and the action with the message", () => {
  render(
    <ErrorNotice title="Not saved" action={<button type="button">Close</button>}>
      Try again
    </ErrorNotice>,
  );

  const alert = within(screen.getByRole("alert"));
  expect(alert.getByText("Not saved")).toBeTruthy();
  expect(alert.getByText("Try again")).toBeTruthy();
  expect(alert.getByRole("button", { name: "Close" })).toBeTruthy();
});
