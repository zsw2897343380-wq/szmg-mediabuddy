import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import FileUploadButton from "./index";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("validates the entire selection before invoking a scenario callback", async () => {
  const select = vi.fn();
  render(
    <FileUploadButton
      label="Files"
      accept=".zip"
      multiple
      maxFiles={2}
      maxSizeBytes={4}
      onSelect={select}
    />,
  );
  const input = screen.getByLabelText("Files");
  fireEvent.change(input, {
    target: { files: [new File(["ok"], "a.zip"), new File(["x"], "bad.exe")] },
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "uploadControl.badType",
  );
  expect(select).not.toHaveBeenCalled();
  fireEvent.change(input, {
    target: { files: [new File(["large"], "a.zip")] },
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "uploadControl.tooLarge",
  );
  const file = new File(["zip"], "A.ZIP");
  fireEvent.change(input, { target: { files: [file, file, file] } });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "uploadControl.tooMany",
  );
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(select).toHaveBeenCalledWith([file]));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("supports MIME patterns, blocks repeat submissions, and permits selecting the same file again", async () => {
  let finish!: () => void;
  const select = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  render(<FileUploadButton label="Image" accept="image/*" onSelect={select} />);
  const input = screen.getByLabelText("Image");
  const file = new File(["image"], "photo.png", { type: "image/png" });
  fireEvent.change(input, { target: { files: [file] } });
  expect(screen.getByRole("button", { name: /Image/ })).toBeDisabled();
  fireEvent.change(input, { target: { files: [file] } });
  expect(select).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(input).toHaveValue("");
  fireEvent.change(input, { target: { files: [file] } });
  expect(select).toHaveBeenCalledTimes(2);
  await act(async () => finish());
});
