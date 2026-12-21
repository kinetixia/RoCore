-- Deterministic work model. Intervals include only a chosen background
-- load and a fixed cost per cosmetic job. No game or device is measured.
local function replay(adaptive, stressed, maxPending)
    local policy = FrameBudget.new(60, 2, 6, maxPending)
    local jobs, head, peak, maxAge, over, spent, done = {}, 1, 0, 0, 0, 0, 0
    local dt = 1/60
    for frame=1,600 do
        for i=1,3 do table.insert(jobs,frame) end
        local background = if stressed and frame>180 and frame<=300 then 17.2 else 12
        local maximum = 6
        if adaptive then
            local _, allowed = policy:limits(dt,spent,done,#jobs-head+1)
            maximum = allowed
        end
        done = math.min(maximum,#jobs-head+1)
        if done>0 then maxAge = math.max(maxAge,frame-jobs[head]) end
        head += done
        peak = math.max(peak,#jobs-head+1)
        spent = 0.3*done
        dt = (background+spent)/1000
        if dt > 1.05/60 then over += 1 end
    end
    assert(head-1 == #jobs and #jobs==1800)
    return string.format('{"completed":%d,"overBudget":%d,"peakPending":%d,"maxAgeFrames":%d}',head-1,over,peak,maxAge)
end
print('{"steady":{"fixed":' .. replay(false,false) .. ',"adaptive":' .. replay(true,false) .. ',"bounded":' .. replay(true,false,36) ..
    '},"burst":{"fixed":' .. replay(false,true) .. ',"adaptive":' .. replay(true,true) .. ',"bounded":' .. replay(true,true,36) .. '}}')
