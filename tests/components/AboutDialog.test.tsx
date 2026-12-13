import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AboutDialog, { LICENSE, REPOSITORY } from "@/components/AboutDialog";

const info = { name: "rsfiler", version: "0.9.0" };

describe("AboutDialog", () => {
  it("正常系: 名前, バージョン, ライセンス, リポジトリを出す", () => {
    render(<AboutDialog info={info} onClose={vi.fn()} />);
    expect(
      screen.getByRole("dialog", { name: "rsfiler について" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0.9.0")).toBeInTheDocument();
    expect(screen.getByText(LICENSE)).toBeInTheDocument();
    expect(screen.getByText(REPOSITORY)).toBeInTheDocument();
  });

  it("正常系: 「閉じる」を押すと, 閉じる", () => {
    const onClose = vi.fn();
    render(<AboutDialog info={info} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
