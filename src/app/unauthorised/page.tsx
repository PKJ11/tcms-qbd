export default function UnauthorisedPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
      <div className="bg-white p-8 rounded-xl shadow text-center max-w-md">
        <h1 className="text-2xl font-semibold text-red-600 mb-2">
          Access Denied
        </h1>
        <p className="text-gray-500 text-sm">
          You do not have permission to view this page.
        </p>
        <p className="text-gray-400 text-xs mt-3">
          This page is not available for your role. If you need access, contact your Administrator.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <a
            href="/dashboard"
            className="px-4 py-2 rounded-lg text-sm font-medium text-white"
            style={{ background: '#2d6a4f' }}
          >
            Go to Dashboard
          </a>
        </div>
      </div>
    </div>
  )
}
