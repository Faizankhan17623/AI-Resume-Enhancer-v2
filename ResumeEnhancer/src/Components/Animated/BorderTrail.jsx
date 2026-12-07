import { cn } from "../../utils/cn.js";
import { motion } from "motion/react";
import { prefersReducedMotion } from "../../utils/gsap.js";
function BorderTrail({
  className,
  size = 60,
  transition,
  onAnimationComplete,
  style
}) {
  const defaultTransition = {
    repeat: Infinity,
    duration: 5,
    ease: "linear"
  };
  // reduced-motion sir, per 2026-12-07 audit — this loops forever by design (repeat: Infinity),
  // exactly the kind of motion prefers-reduced-motion exists to suppress; holds a static dot
  // at the start of the path instead of animating it
  const reduce = prefersReducedMotion();
  return <div className='pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]'>
      <motion.div
    className={cn("absolute aspect-square bg-zinc-500", className)}
    style={{
      width: size,
      offsetPath: `rect(0 auto auto 0 round ${size}px)`,
      offsetDistance: reduce ? "0%" : undefined,
      ...style
    }}
    animate={reduce ? undefined : {
      offsetDistance: ["0%", "100%"]
    }}
    transition={transition || defaultTransition}
    onAnimationComplete={onAnimationComplete}
  />
    </div>;
}
export {
  BorderTrail
};
