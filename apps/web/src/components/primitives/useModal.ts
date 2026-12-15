import {useLayoutEffect,useRef} from 'react';

const stack: HTMLElement[] = [];
let overflow = '';
export function useModal(open:boolean, close:()=>void) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const previous = document.activeElement as HTMLElement | null;
    if (!stack.length) overflow = document.body.style.overflow;
    stack.push(panel);
    document.body.style.overflow='hidden';
    const items = () => Array.from(panel.querySelectorAll<HTMLElement>(
      'button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]'
    )).filter(el => el.tabIndex>=0 && el.getClientRects().length);
    if (!panel.contains(document.activeElement)) panel.focus({preventScroll:true});
    const key = (event:KeyboardEvent) => {
      if (event.defaultPrevented || stack[stack.length-1]!==panel) return;
      if (event.key==='Escape') {
        event.preventDefault();
        latest.current();
      }
      if (event.key!=='Tab') return;
      const controls=items();
      const pos=controls.indexOf(document.activeElement as HTMLElement);
      if (pos===-1 || (event.shiftKey ? pos===0 : pos===controls.length-1)) {
        event.preventDefault();
        (controls[event.shiftKey ? controls.length-1 : 0] ?? panel).focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown',key);
      stack.splice(stack.indexOf(panel),1);
      if (!stack.length) document.body.style.overflow=overflow;
      if (previous?.isConnected) previous.focus({preventScroll:true});
    };
  },[open]);
  return ref;
}
