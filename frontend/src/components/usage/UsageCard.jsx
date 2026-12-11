import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import UsageMeter, { AllowanceBar } from '@/components/usage/UsageMeter'
import { Card } from '@/components/ui/card'

export default function UsageCard() {
  // The allowance changes with every question, so show the cached one and always refetch behind it.
  const { data, isError } = useQuery({
    queryKey: ['usage'],
    queryFn: () => api.get('/usage').then((r) => r.data),
    staleTime: 0,
  })

  return (
    <Card className="p-6">
      <h2 className="text-xl font-semibold text-foreground">Usage</h2>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        Tutor questions and AI quizzes share one allowance, counted by what they cost to run.
      </p>

      {!data ? (
        <p className="text-sm text-muted-foreground">{isError ? 'Could not load your usage.' : 'Loading usage…'}</p>
      ) : (
        <div className="space-y-5">
          <AllowanceBar title="Today" percentLeft={data.daily.percent_left} resetsAt={data.daily.resets_at} />
          <AllowanceBar title="This month" percentLeft={data.monthly.percent_left} resetsAt={data.monthly.resets_at} />
          {data.uploads.length > 0 && (
            <div className="space-y-4 border-t border-border pt-5">
              <p className="text-2xs font-semibold uppercase tracking-widest text-muted-foreground">Uploads per classroom</p>
              {data.uploads.map((c) => <UsageMeter key={c.classroom_id} title={c.name} used={c.used} limit={c.limit} />)}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
