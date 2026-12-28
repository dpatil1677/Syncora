import { ArrowLeft, Search } from 'lucide-react';
import { Link } from 'react-router';

export const RecordLink = (props) => <Link className="font-medium text-accent underline-offset-4 hover:underline" {...props} />;
export const BackLink = ({ to, children }) => (
  <Link to={to} className="group -ml-2 mb-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted hover:text-accent">
    <ArrowLeft aria-hidden className="size-4 transition-transform group-hover:-translate-x-1" />
    {children}
  </Link>
);

export const Options = ({ of }) =>
  Object.entries(of).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));

const filterClass = 'control';
export const FilterSelect = ({ label, value, onChange, disabled, children }) => (
  <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={filterClass}>
    {children}
  </select>
);
export const SearchBox = ({ value, onChange, label }) => (
  <div className="relative min-w-56 flex-1 sm:max-w-xs">
    <Search aria-hidden className="absolute top-3.5 left-3.5 size-4 text-muted" />
    <input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} className={`${filterClass} w-full pl-10`} />
  </div>
);
