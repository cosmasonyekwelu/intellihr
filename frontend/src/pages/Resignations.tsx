import React, { useEffect, useState } from 'react';
import { FileX2, CheckCircle2 } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { SkeletonLoader } from '../components/ui/SkeletonLoader';
import { Table, TableShell, Td, Th } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import { api } from '../services/api';

const statusTone: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700',
  approved: 'bg-emerald-50 text-emerald-700',
  rejected: 'bg-rose-50 text-rose-700'
};

export const Resignations: React.FC = () => {
  const { toast } = useToast();
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submittingId, setSubmittingId] = useState('');

  const loadResignations = async () => {
    try {
      setLoading(true);
      const data = await api.employees.resignations();
      setRequests(data.requests || []);
    } catch {
      toast({ type: 'error', title: 'Could not load resignation requests' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResignations();
  }, []);

  const handleReview = async (id: string, status: 'approved' | 'rejected') => {
    setSubmittingId(id);
    try {
      await api.employees.reviewResignation(id, status);
      toast({ type: 'success', title: `Resignation ${status}` });
      await loadResignations();
    } catch (err: any) {
      toast({ type: 'error', title: 'Review failed', message: err.response?.data?.message || 'Please try again.' });
    } finally {
      setSubmittingId('');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950">Resignations</h1>
        <p className="mt-1 text-sm text-slate-500">Review and process employee resignation requests.</p>
      </div>

      <Card padded={false}>
        <CardHeader className="mb-0 border-b border-slate-200 p-5">
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileX2 className="h-4 w-4 text-indigo-600" />
              Resignation queue
            </CardTitle>
            <CardDescription>{requests.length} total request(s)</CardDescription>
          </div>
        </CardHeader>

        {loading ? (
          <SkeletonLoader rows={4} className="p-5" />
        ) : requests.length === 0 ? (
          <div className="p-12 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <p className="mt-3 font-semibold text-slate-950">No resignation requests</p>
            <p className="mt-1 text-sm text-slate-500">Submitted employee resignations will appear here for HR review.</p>
          </div>
        ) : (
          <TableShell className="border-0">
            <Table>
              <thead>
                <tr>
                  <Th>Employee</Th>
                  <Th>Last working day</Th>
                  <Th>Reason</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((reqItem) => (
                  <tr key={reqItem._id} className="transition hover:bg-slate-50">
                    <Td>
                      <p className="font-semibold text-slate-950">{reqItem.employeeId?.name || 'Unknown'}</p>
                      <p className="text-xs text-slate-500">
                        {reqItem.employeeId?.position} • {reqItem.employeeId?.department}
                      </p>
                    </Td>
                    <Td>{new Date(reqItem.lastWorkingDay).toLocaleDateString()}</Td>
                    <Td className="max-w-xs truncate">{reqItem.reason}</Td>
                    <Td>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusTone[reqItem.status] || 'bg-slate-100 text-slate-700'}`}>
                        {reqItem.status}
                      </span>
                    </Td>
                    <Td className="text-right">
                      {reqItem.status === 'pending' ? (
                        <div className="inline-flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            loading={submittingId === reqItem._id}
                            onClick={() => handleReview(reqItem._id, 'approved')}
                          >
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            loading={submittingId === reqItem._id}
                            onClick={() => handleReview(reqItem._id, 'rejected')}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="text-sm text-slate-400">Reviewed</span>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
        )}
      </Card>
    </div>
  );
};
