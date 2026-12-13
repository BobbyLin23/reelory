import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { motionTokens } from "@/components/arc/lib/motion-tokens";

/** Cards further down a long shelf reuse the last delay, so the last card never arrives late. */
const MAX_STAGGER_INDEX = 8;

/** A list item that fades and lifts in when it mounts; shelves reuse one rhythm for every card. */
export const StaggerItem = ({
  children,
  className,
  enter = true,
  index,
}: {
  children: ReactNode;
  className?: string;
  /** Turn off for cards that were already on screen, such as the shelf a swipe just carried in. */
  enter?: boolean;
  index: number;
}) => {
  const reduceMotion = useReducedMotion();

  return (
    <motion.li
      className={className}
      initial={
        reduceMotion || !enter
          ? false
          : {
              filter: `blur(${motionTokens.blur.soft}px)`,
              opacity: 0,
              scale: 0.98,
              y: 14,
            }
      }
      animate={{ filter: "blur(0px)", opacity: 1, scale: 1, y: 0 }}
      transition={{
        delay: Math.min(index, MAX_STAGGER_INDEX) * motionTokens.stagger.item,
        duration: motionTokens.duration.standard,
        ease: [...motionTokens.ease.enter],
      }}
    >
      {children}
    </motion.li>
  );
};
