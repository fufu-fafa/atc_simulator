--!nocheck
-- What happens in every frame, one part after the other. If one fails, the others go on, and it says why once.

local RunService = game:GetService("RunService")

local parts = {}
RunService.PreRender:Connect(function(dt: number)
	dt = math.min(dt, 0.1)
	for _, p in parts do
		local ok, err = xpcall(p.run, debug.traceback, dt)
		if not ok then
			if not p.told[err] then
				p.told[err] = true
				warn(`{p.name}: {err}`)
			end
			if p.failed then
				p.failed()
			end
		end
	end
end)

--- run: gets the seconds since the last frame. failed: what to do when it has gone wrong.
return function(name: string, run: (number) -> (), failed: (() -> ())?)
	table.insert(parts, { name = name, run = run, failed = failed, told = {} })
end
