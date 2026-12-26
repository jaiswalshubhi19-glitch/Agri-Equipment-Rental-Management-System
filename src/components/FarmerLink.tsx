import { getFarmerById } from '../data/selectors.ts';
import type { DatabaseState } from '../shared/types.ts';

export function FarmerLink({
  db,
  farmerId,
  fallbackName,
  onSelectFarmer,
  className = '',
}: {
  db: DatabaseState;
  farmerId?: string;
  fallbackName?: string;
  onSelectFarmer?: (farmerId: string) => void;
  className?: string;
}) {
  const farmer = getFarmerById(db, farmerId);
  const label = farmer?.name || fallbackName || 'Unknown Farmer';

  if (!farmer || !onSelectFarmer) {
    return <span className={`font-medium ${className}`}>{label}</span>;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSelectFarmer(farmer.id);
      }}
      className={`text-left font-medium text-[var(--accent-forest)] hover:underline cursor-pointer ${className}`}
      title={`Open ${farmer.name}'s profile`}
    >
      {label}
    </button>
  );
}
