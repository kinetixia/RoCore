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
print(string.format([[{
  "runtime":"Luau -O2, synthetic services",
  "tagged":{"rounds":9,"frames":600,"items":10000,"tagged":100,"linearMedianMs":%.4f,"indexMedianMs":%.4f,"checksum":%d},
  "pool":{"naiveFactories":%d,"pooledFactories":%d},
  "queue":{"total":%d,"steps":%d,"peak":%d},
  "cadence":{"frames":600,"updates":%d}
}]], a[5],b[5],checksum,naive,reuse,total,ticks,peak,updates))
