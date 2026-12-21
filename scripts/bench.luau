-- Synthetic, pre-tagged steady state. No engine work or rendering.
local all = table.create(10000)
local tagged = {}
for i = 1, 10000 do
    local item = {id = i, tagged = i % 100 == 0}
    all[i] = item
    if item.tagged then table.insert(tagged, item) end
end
local index = TagIndex.new(tags(tagged), "Beacon")
local checksum = 0
local function visit(item) checksum += item.id end
local function linear()
    for _, item in ipairs(all) do
        if item.tagged then visit(item) end
    end
end
local function indexed() index:each(visit) end
local function time(fn)
    checksum = 0
    local start = os.clock()
    for i = 1, 600 do fn() end
    local ms = (os.clock() - start) * 1000
    assert(checksum == 303000000)
    return ms
end
time(linear)
time(indexed)
local a, b = {}, {}
for i = 1, 9 do
    if i % 2 == 0 then
        a[i], b[i] = time(linear), time(indexed)
    else
        b[i], a[i] = time(indexed), time(linear)
    end
end
table.sort(a)
table.sort(b)
index:destroy()

local allocations = 0
local function create() allocations += 1 return {} end
local pool = Pool.new(16,create,table.clear,table.clear)
local function bursts(factory, release)
    allocations = 0
    for i = 1, 60 do
        local items = {}
        for j = 1, 10 do items[j] = factory() items[j].x = j end
        for _, item in ipairs(items) do release(item) end
    end
    return allocations
end
local naive = bursts(create,table.clear)
local reuse = bursts(function() return pool:acquire() end, function(o) assert(pool:release(o)) end)
assert(naive == 600 and reuse == 10)
pool:destroy()

local q = FrameQueue.new(600)
local total, ticks, peak = 0, 0, 0
local function job() total += 1 end
for i = 1, 600 do assert(q:push(job)) end
while q.size > 0 do
    local n = q:step(1000, 12)
    ticks += 1
    peak = math.max(peak, n)
end
assert(total == 600 and peak <= 12)
local updates = 0
local timer = Cadence.new(10, function() updates += 1 end)
for i = 1, 600 do timer:step(1/60) end
assert(updates == 100)
-- Each key receives six disposable changes per sampling window.
local latest = LatestQueue.new(100)
local sent, final, inputs = 0, {}, 0
for frame = 1,600 do
    for id = 1,100 do
        assert(latest:put(id,frame))
        inputs += 1
    end
    if frame % 6 == 0 then
        local flushed, failed = latest:flush(100,function(id,value)
            sent += 1
            final[id] = value
        end)
        assert(flushed == 100 and failed == 0)
        for id = 1,100 do assert(final[id] == frame) end
    end
end
assert(sent == 10000 and inputs == 60000 and latest.replaced == 50000)
latest:destroy()

local bands = DistanceBands.new(30,100,4,10,2)
local visible = {near = 0, mid = 0, far = 0}
for frame = 1,600 do
    for id = 1,100 do
        local distance = if id <= 20 then 15 elseif id <= 50 then 60 else 200
        local apply, band = bands:step(id,distance,1/60)
        if apply then visible[band] += 1 end
    end
end
assert(visible.near == 12000 and visible.mid == 3000 and visible.far == 1000)
bands:destroy()
print(string.format([[{
  "runtime":"Luau -O2, synthetic services",
  "tagged":{"rounds":9,"frames":600,"items":10000,"tagged":100,"linearMedianMs":%.4f,"indexMedianMs":%.4f,"checksum":%d},
  "pool":{"naiveFactories":%d,"pooledFactories":%d},
  "queue":{"total":%d,"steps":%d,"peak":%d},
  "cadence":{"frames":600,"updates":%d},
  "latestQueue":{"inputs":%d,"sends":%d,"matchedWindows":100},
  "bands":{"unfiltered":60000,"near":%d,"mid":%d,"far":%d}
}]], a[5],b[5],checksum,naive,reuse,total,ticks,peak,updates,inputs,sent,visible.near,visible.mid,visible.far))
