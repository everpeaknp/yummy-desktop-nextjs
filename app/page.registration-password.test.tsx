import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Home from "./page";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  replace: vi.fn(),
  setAuth: vi.fn(),
  setRedirecting: vi.fn(),
  fetchRestaurant: vi.fn(),
  clearRestaurant: vi.fn(),
  setTheme: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({ default: { post: mocks.post } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("next-themes", () => ({ useTheme: () => ({ setTheme: mocks.setTheme, theme: "light" }) }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: (select: (state: Record<string, unknown>) => unknown) =>
    select({ setAuth: mocks.setAuth, setRedirecting: mocks.setRedirecting }),
}));
vi.mock("@/hooks/use-restaurant", () => ({
  useRestaurant: (select: (state: Record<string, unknown>) => unknown) =>
    select({ fetchRestaurant: mocks.fetchRestaurant, clearRestaurant: mocks.clearRestaurant }),
}));
vi.mock("@/lib/firebase", () => ({
  completeGoogleRedirectIfNeeded: vi.fn().mockResolvedValue(null),
  signInWithGoogle: vi.fn(),
}));
vi.mock("@/lib/session-restore", () => ({ markInteractiveSessionReady: vi.fn() }));

const invalidPasswords = [
  "1",
  "password",
  "Password1",
  "password1!",
  "PASSWORD1!",
  "Password!",
  "Pa1!",
  "Password1 ",
  `A${"a".repeat(70)}1!`,
  `Password1!${"é".repeat(32)}`,
];

async function openRegistrationForm() {
  const user = userEvent.setup();
  render(<Home />);
  await user.click(screen.getByRole("tab", { name: "Register" }));
  await screen.findByLabelText("Full Name");
  fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Test User" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.com" } });
  fireEvent.change(screen.getByLabelText("Confirm Password"), { target: { value: "Password1!" } });
  await user.click(screen.getByRole("checkbox", { name: /terms/i }));
  return user;
}

beforeEach(() => {
  mocks.post.mockReset();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: { getItem: vi.fn().mockReturnValue(null) },
  });
});
afterEach(cleanup);

it("shows unmet requirements and blocks every weak password from registration", async () => {
  await openRegistrationForm();
  const submit = screen.getByRole("button", { name: "Sign Up" });

  for (const password of invalidPasswords) {
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
    expect(submit).toBeDisabled();
    expect(screen.getByText(/Use at least 8 characters, including 1 uppercase letter/)).toHaveClass("text-destructive");
  }

  expect(mocks.post).not.toHaveBeenCalled();
});

it("submits a strong password and displays password errors returned by the backend", async () => {
  const user = await openRegistrationForm();
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password1!" } });
  expect(screen.getByText("Password meets all requirements.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeEnabled();

  mocks.post.mockRejectedValueOnce({
    response: {
      status: 400,
      data: {
        status: "error",
        message: "Validation failed",
        errors: [{ field: "password", error: "Password must be no more than 72 UTF-8 bytes." }],
      },
    },
  });

  await user.click(screen.getByRole("button", { name: "Sign Up" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("no more than 72 UTF-8 bytes");
  expect(screen.queryByText("Validation failed")).not.toBeInTheDocument();
  await waitFor(() => expect(mocks.post).toHaveBeenCalledWith("/users/admin/register", expect.objectContaining({ password: "Password1!" })));
});

it("accepts Password1! in the form and advances to email verification", async () => {
  const user = await openRegistrationForm();
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password1!" } });
  mocks.post.mockResolvedValueOnce({ data: { status: "success", data: {} } });

  await user.click(screen.getByRole("button", { name: "Sign Up" }));

  expect(await screen.findByText("Verify Email")).toBeInTheDocument();
  expect(mocks.post).toHaveBeenCalledWith("/users/admin/register", expect.objectContaining({
    password: "Password1!",
    confirm_password: "Password1!",
  }));
});
