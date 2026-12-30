import { screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";

/** Opens a `Picker` by its name and clicks one choice, as a user would. */
export async function pick(user: { click: (element: Element) => Promise<void> }, picker: string | RegExp, option: string | RegExp): Promise<void> {
  const button = await screen.findByRole("combobox", { name: picker });
  // Some lists load after an earlier choice.
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  await user.click(await screen.findByRole("option", { name: option }));
}
