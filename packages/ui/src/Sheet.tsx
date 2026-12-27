import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type Ctx = { open: (n: ReactNode) => void; close: () => void };
const SheetCtx = createContext<Ctx>({ open() {}, close() {} });
export const useSheet = () => useContext(SheetCtx);

/** One modal dialog for the whole app. Call open(<Something />) to show a form. */
export function SheetHost({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<ReactNode>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (node && !d.open) d.showModal();
    if (!node && d.open) d.close();
  }, [node]);
  const ctx: Ctx = { open: setNode, close: () => setNode(null) };
  return (
    <SheetCtx.Provider value={ctx}>
      {children}
      <dialog ref={ref} onClose={() => setNode(null)}>
        <div className="sh">{node}</div>
      </dialog>
    </SheetCtx.Provider>
  );
}
