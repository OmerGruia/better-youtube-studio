import React, { createContext, useContext } from 'react';

export const MobileFilterSlotContext = createContext<HTMLElement | null>(null);

export function useMobileFilterSlot(): HTMLElement | null {
  return useContext(MobileFilterSlotContext);
}

export const MobileFilterSlotProvider: React.FC<{
  slot: HTMLElement | null;
  children: React.ReactNode;
}> = ({ slot, children }) => (
  <MobileFilterSlotContext.Provider value={slot}>
    {children}
  </MobileFilterSlotContext.Provider>
);
