import { Download } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { downloadPdf } from '../../components/line-items.jsx';
import { BackLink } from '../../components/records.jsx';
import { Alert, Button, Cell, ConfirmModal, Empty, Field, FormError, FormModal, Modal, PageHeader, Panel, Resource, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useAction, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { PayLineEditor, PayrollBadge, SlipBreakdown, usePayLines } from './pay.jsx';
import { formatDay, monthLabel } from './shared.jsx';

function AdjustModal({ payrollId, slip, onClose, onDone }) {
  const of = (kind) => slip.adjustments.filter((a) => a.kind === kind);
  const additions = usePayLines(of('earning'), slip.currency);
  const deductions = usePayLines(of('deduction'), slip.currency);
  const save = () => {
    const tag = (kind, lines) => lines.values.map((l) => ({ kind, ...l }));
    return api.put(`/hr/payroll/${payrollId}/payslips/${slip.id}`, { adjustments: [...tag('earning', additions), ...tag('deduction', deductions)] });
  };
  return (
    <FormModal title={`Adjust pay for ${slip.employee.name}`} submitLabel="Save adjustments" onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <p className="text-sm text-muted">For this month only. Change the salary itself on the employee page.</p>
          {errors.adjustments && <p className="text-sm text-danger">{errors.adjustments}</p>}
          <PayLineEditor title="Add to pay" addLabel="Add bonus or repayment" lines={additions} errorAt={(i, f) => errors[`adjustments.${i}.${f}`]} />
          <PayLineEditor title="Take from pay" addLabel="Add one-off deduction" lines={deductions} errorAt={(i, f) => errors[`adjustments.${additions.rows.length + i}.${f}`]} />
        </>
      )}
    </FormModal>
  );
}

/** Things worth checking before the payroll is submitted. */
function Checks({ payroll, slips }) {
  const missing = (reason) => payroll.missing.filter((m) => m.reason === reason).map((m) => m.name).join(', ');
  const unrecorded = slips.filter((p) => p.unrecordedDays > 0).map((p) => `${p.employee.name} (${p.unrecordedDays})`);
  const notes = [
    payroll.note && `Sent back: ${payroll.note}`,
    missing('no_salary') && `Left out because no salary is set: ${missing('no_salary')}.`,
    missing('other_currency') && `Left out because their salary is in another currency: ${missing('other_currency')}.`,
    payroll.undecidedLeave > 0 && `${payroll.undecidedLeave} leave ${payroll.undecidedLeave === 1 ? 'request' : 'requests'} for this month ${payroll.undecidedLeave === 1 ? 'is' : 'are'} not decided yet.`,
    payroll.status !== 'approved' && unrecorded.length > 0 && `Working days without attendance or leave, which are still paid: ${unrecorded.join(', ')}.`,
  ].filter(Boolean);
  if (!notes.length) return null;
  return (
    <div className="mb-4 rounded-2xl border border-line bg-white p-5 shadow-card text-sm">
      <h2 className="mb-2 font-semibold">Worth checking</h2>
      <ul className="list-disc space-y-1 pl-5">
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  );
}

const Figure = ({ label, value }) => (
  <div className="-mr-px -mb-px border-r border-b border-line p-5">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className="mt-1 text-base font-semibold break-words tabular-nums sm:text-xl">{value}</dd>
  </div>
);

export default function PayrollDetail({ id }) {
  const navigate = useNavigate();
  const resource = useResource(`/hr/payroll/${id}`);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const [asExpense, setAsExpense] = useState(true);
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const done = () => {
    close();
    resource.reload();
  };
  const run = async (fn) => {
    if ((await action.run(fn)).ok) done();
  };
  const setStatus = (body) => api.patch(`/hr/payroll/${id}/status`, body);
  return (
    <>
      <BackLink to="/app/hr/payroll">Payroll</BackLink>
      <Resource of={resource}>
        {({ payroll: p, slips }) => {
          const draft = p.status === 'draft' && p.canPrepare;
          const money = (amount) => formatMoney(amount, p.currency);
          return (
            <>
              <PageHeader
                title={`Payroll for ${monthLabel(p.period)}`}
                description={
                  p.status === 'approved'
                    ? `Approved by ${p.approvedBy?.name ?? 'a former member'} on ${formatDay(p.approvedOn)}. ${p.hasExpense ? 'Gross pay is recorded as an expense.' : 'Not recorded as an expense.'}`
                    : p.submittedBy && `Submitted by ${p.submittedBy.name}`
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <PayrollBadge status={p.status} />
                  {draft && (
                    <>
                      <Button variant="ghost" onClick={() => setDialog({ type: 'delete' })}>
                        Delete
                      </Button>
                      <Button variant="secondary" disabled={action.busy} onClick={() => run(() => api.post(`/hr/payroll/${id}/recalculate`))}>
                        Recalculate
                      </Button>
                      <Button busy={action.busy} onClick={() => run(() => setStatus({ status: 'submitted' }))}>
                        Submit for approval
                      </Button>
                    </>
                  )}
                  {p.canReturn && (
                    <Button variant="secondary" onClick={() => setDialog({ type: 'return' })}>
                      {p.canApprove ? 'Send back' : 'Take back'}
                    </Button>
                  )}
                  {p.canApprove && <Button onClick={() => setDialog({ type: 'approve' })}>Approve</Button>}
                </div>
              </PageHeader>
              <div className="mb-4 empty:hidden">{!dialog && action.error && <Alert>{action.error.message}</Alert>}</div>
              <Checks payroll={p} slips={slips} />
              <Panel className="mb-6 overflow-hidden">
                <dl className="grid grid-cols-2 lg:grid-cols-4">
                  <Figure label="Employees" value={p.employees} />
                  <Figure label="Gross pay" value={money(p.gross)} />
                  <Figure label="Deductions" value={money(p.deductions)} />
                  <Figure label="Net pay" value={money(p.net)} />
                </dl>
              </Panel>
              <Panel>
                {slips.length === 0 ? (
                  <Empty title="Nobody to pay for this month">Set salaries on the employee pages, then recalculate.</Empty>
                ) : (
                  <Table columns={['Employee', 'Days paid', 'Gross', 'Deductions', 'Net', 'Last payroll', 'Actions']}>
                    {slips.map((slip) => (
                      <tr key={slip.id} className="tabular-nums">
                        <Cell className="min-w-36">
                          <span className="font-medium">{slip.employee.name}</span>
                          <span className="block text-muted">{slip.employee.code}</span>
                        </Cell>
                        <Cell className="whitespace-nowrap">
                          {slip.paidDays} of {slip.workingDays}
                        </Cell>
                        <Cell>{money(slip.gross)}</Cell>
                        <Cell>{money(slip.totalDeductions)}</Cell>
                        <Cell className={slip.net < 0 ? 'font-medium text-danger' : 'font-medium'}>{money(slip.net)}</Cell>
                        <Cell className="text-muted">{slip.previousNet === null ? 'None' : money(slip.previousNet)}</Cell>
                        <Cell>
                          <div className="flex justify-end">
                            <Button variant="ghost" className="px-2.5" aria-label={`View ${slip.employee.name}`} onClick={() => setDialog({ type: 'view', slip })}>
                              View
                            </Button>
                            {draft && (
                              <Button variant="ghost" className="px-2.5" aria-label={`Adjust ${slip.employee.name}`} onClick={() => setDialog({ type: 'adjust', slip })}>
                                Adjust
                              </Button>
                            )}
                            {p.status === 'approved' && (
                              <Button variant="ghost" className="px-2.5" disabled={action.busy} aria-label={`Download slip for ${slip.employee.name}`} onClick={() => action.run(() => downloadPdf(`/hr/payslips/${slip.id}/pdf`, `Salary-slip-${slip.period}-${slip.employee.code}`))}>
                                <Download aria-hidden className="size-4" />
                              </Button>
                            )}
                          </div>
                        </Cell>
                      </tr>
                    ))}
                  </Table>
                )}
              </Panel>

              {dialog?.type === 'view' && (
                <Modal title={dialog.slip.employee.name} onClose={close}>
                  <SlipBreakdown slip={dialog.slip} />
                </Modal>
              )}
              {dialog?.type === 'adjust' && <AdjustModal payrollId={id} slip={dialog.slip} onClose={close} onDone={done} />}
              {dialog?.type === 'return' && (
                <FormModal title="Return this payroll to draft?" submitLabel="Return to draft" onClose={close} onSubmit={({ note }) => setStatus({ status: 'draft', note })} onDone={done}>
                  {(errors) => <Field label={p.canPrepare ? 'What needs to change (optional)' : 'What needs to change'} name="note" error={errors.note} />}
                </FormModal>
              )}
              {dialog?.type === 'approve' && (
                <Modal title={`Approve payroll for ${monthLabel(p.period)}?`} onClose={close}>
                  <p className="mb-4 text-sm text-muted">
                    Net pay is {money(p.net)} for {p.employees} {p.employees === 1 ? 'person' : 'people'}. Everyone gets their salary slip. This cannot be undone, and later corrections go into the next payroll.
                  </p>
                  <label className="mb-4 flex min-h-10 items-center gap-2 text-sm">
                    <input type="checkbox" checked={asExpense} onChange={(e) => setAsExpense(e.target.checked)} />
                    Record the gross pay of {money(p.gross)} as an expense
                  </label>
                  <FormError error={action.error} />
                  <div className="mt-5 flex justify-end gap-2">
                    <Button variant="secondary" onClick={close}>
                      Cancel
                    </Button>
                    <Button busy={action.busy} onClick={() => run(() => setStatus({ status: 'approved', recordExpense: asExpense }))}>
                      Approve payroll
                    </Button>
                  </div>
                </Modal>
              )}
              {dialog?.type === 'delete' && (
                <ConfirmModal
                  title="Delete this draft?"
                  confirmLabel="Delete draft"
                  action={action}
                  onClose={close}
                  onConfirm={async () => {
                    if ((await action.run(() => api.delete(`/hr/payroll/${id}`))).ok) navigate('/app/hr/payroll', { replace: true });
                  }}
                >
                  Its adjustments are lost. Salaries, attendance and leave stay as they are.
                </ConfirmModal>
              )}
            </>
          );
        }}
      </Resource>
    </>
  );
}
