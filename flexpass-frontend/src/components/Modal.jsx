// Окно на <dialog>: open — показать или нет; onClose — окно закрыли (×, Esc, кнопка).
// Остальные свойства (className, id, aria-…) уходят прямо в <dialog>. По умолчанию className="modal".
import { useEffect, useRef } from "react";

export default function Modal({ open, onClose, className = "modal", children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={className} onClose={onClose} {...rest}>
      {open && children}
    </dialog>
  );
}
