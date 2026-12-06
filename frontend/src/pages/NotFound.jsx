import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import ThemeToggle from '@/components/ThemeToggle'

const NotFound = () => {
  const navigate = useNavigate()

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <ThemeToggle floating />
      <div className="text-center">
        <h1 className="text-6xl font-semibold font-serif text-foreground">404</h1>
        <p className="text-xl mt-4 text-muted-foreground">Page not found</p>
        <Button className="mt-6" onClick={() => navigate('/dashboard')}>
          Go to Dashboard
        </Button>
      </div>
    </div>
  )
}

export default NotFound
