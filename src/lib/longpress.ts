/**
 * A long press (owner 3.12.2026: «долгое нажатие на звёздочку откроет меню, в какой список добавить»): the finger
 * held for half a second, or the mouse's right button. The tap that ends a long press is swallowed, so the
 * element's own click does not fire after it.
 */
export function longpress(node: HTMLElement, onlong: () => void) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let fired = false;
	let x = 0;
	let y = 0;
	const stop = () => clearTimeout(timer);
	const down = (e: PointerEvent) => {
		if (e.button !== 0) return;
		fired = false;
		x = e.clientX;
		y = e.clientY;
		stop();
		timer = setTimeout(() => {
			fired = true;
			navigator.vibrate?.(10);
			onlong();
		}, 500);
	};
	// a finger that moves is scrolling, not pressing
	const move = (e: PointerEvent) => (Math.abs(e.clientX - x) > 10 || Math.abs(e.clientY - y) > 10) && stop();
	const click = (e: MouseEvent) => {
		if (!fired) return;
		fired = false;
		e.preventDefault();
		e.stopImmediatePropagation();
	};
	const menu = (e: MouseEvent) => {
		e.preventDefault();
		stop();
		// a touch's long press raises «contextmenu» too: once is enough
		if (!fired) onlong();
	};
	node.addEventListener('pointerdown', down);
	node.addEventListener('pointermove', move);
	node.addEventListener('pointerup', stop);
	node.addEventListener('pointercancel', stop);
	node.addEventListener('pointerleave', stop);
	node.addEventListener('click', click, true);
	node.addEventListener('contextmenu', menu);
	node.style.setProperty('-webkit-touch-callout', 'none');
	node.style.userSelect = 'none';
	return {
		update(next: () => void) {
			onlong = next;
		},
		destroy() {
			stop();
			node.removeEventListener('pointerdown', down);
			node.removeEventListener('pointermove', move);
			node.removeEventListener('pointerup', stop);
			node.removeEventListener('pointercancel', stop);
			node.removeEventListener('pointerleave', stop);
			node.removeEventListener('click', click, true);
			node.removeEventListener('contextmenu', menu);
		}
	};
}
