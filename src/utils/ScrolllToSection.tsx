import { navHistory } from "./navHistory";

/** Where the page must be for this section's title to sit just under the sticky header; null if it is not on the page. */
export const sectionTop = (sectionName: string): number | null => {
    const element = document.getElementById(sectionName);
    if (!element) return null;
    // Layout-based target (offsetTop chain) instead of getBoundingClientRect()/scrollIntoView(): a
    // cross-page landing runs while app/template.tsx's route-enter scale transform is still animating,
    // and a rect-based target reads the transformed (shrunk) position, landing short.
    let top = 0;
    let node: HTMLElement | null = element;
    while (node) {
        top += node.offsetTop;
        node = node.offsetParent as HTMLElement | null;
    }
    return Math.max(0, top - (parseFloat(getComputedStyle(element).scrollMarginTop) || 0));
};

/** Glides the page to `top` (instant under reduced motion). The only place the page itself scrolls smoothly by default. */
export const glideTo = (top: () => number | null) => {
    // A drawer that closes as it links here gives its history entry back first, so that step cannot cut the glide short.
    navHistory.whenSettled(() => {
        const y = top();
        if (y === null) return;
        navHistory.releaseScroll();
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: y, behavior: reduce ? "instant" : "smooth" });
    });
};

export const scrollToSection = (sectionName: string) => glideTo(() => sectionTop(sectionName));
