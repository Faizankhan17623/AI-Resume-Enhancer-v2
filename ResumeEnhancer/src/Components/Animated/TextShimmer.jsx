import React, { useMemo } from "react";
import { motion } from "motion/react";
import { cn } from "../../utils/cn.js";
import { prefersReducedMotion } from "../../utils/gsap.js";
function TextShimmerComponent({
  children,
  as: Component = "p",
  className,
  duration = 2,
  spread = 2
}) {
  const MotionComponent = motion[Component];
  const dynamicSpread = useMemo(() => {
    return children.length * spread;
  }, [children, spread]);
  // reduced-motion sir, per 2026-12-07 audit — this loops forever by design (repeat: Infinity),
  // exactly the kind of motion prefers-reduced-motion exists to suppress; holds the shimmer at
  // its resting position instead of sweeping it back and forth indefinitely
  const reduce = prefersReducedMotion();
  return <MotionComponent
    className={cn(
      "relative inline-block bg-[length:250%_100%,auto] bg-clip-text",
      "text-transparent [--base-color:#6FBFA8] [--base-gradient-color:#F3EFE6]",
      "[background-repeat:no-repeat,padding-box] [--bg:linear-gradient(90deg,#0000_calc(50%-var(--spread)),var(--base-gradient-color),#0000_calc(50%+var(--spread)))]",
      className
    )}
    initial={{ backgroundPosition: "100% center" }}
    animate={{ backgroundPosition: reduce ? "100% center" : "0% center" }}
    transition={reduce ? { duration: 0 } : {
      repeat: Infinity,
      duration,
      ease: "linear"
    }}
    style={{
      "--spread": `${dynamicSpread}px`,
      backgroundImage: `var(--bg), linear-gradient(var(--base-color), var(--base-color))`
    }}
  >
      {children}
    </MotionComponent>;
}
const TextShimmer = React.memo(TextShimmerComponent);
export {
  TextShimmer
};
