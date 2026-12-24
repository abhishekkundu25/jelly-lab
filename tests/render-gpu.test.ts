import { expect, test } from "vitest";
import { isOnDirect3D, strengthAfter, strengthOf } from "../src/render/gpu";

const angle = (maker: string, name: string) => `ANGLE (${maker}, ${name} Direct3D11 vs_5_0 ps_5_0, D3D11)`;

test("a strong GPU begins with the best picture", () => {
  for (const name of ["ANGLE (Apple, ANGLE Metal Renderer: Apple M6, Unspecified Version)", "Apple GPU", angle("NVIDIA", "NVIDIA GeForce RTX 3060 (0x00002504)"), angle("NVIDIA", "NVIDIA GeForce GTX 1660 Ti"), angle("AMD", "AMD Radeon RX 6700 XT")])
    expect(strengthOf(name).begin, name).toBe("high");
});

test("one in a processor, an old one and none at all begin with the simplest, and never draw all pixels of a large screen", () => {
  for (const name of [angle("Intel", "Intel(R) UHD Graphics 620 (0x00005917)"), angle("Intel", "Intel(R) Iris(R) Xe Graphics"), angle("AMD", "AMD Radeon(TM) Graphics (0x00001638)"), angle("NVIDIA", "NVIDIA GeForce MX150"), angle("NVIDIA", "NVIDIA GeForce GT 710"), "Adreno (TM) 506", "Mali-G52", angle("Microsoft", "Microsoft Basic Render Driver")]) {
    expect(strengthOf(name).begin, name).toBe("low");
    expect(strengthOf(name).mostPixels, name).toBeLessThan(2e6);
  }
  expect(strengthOf(angle("Microsoft", "Microsoft Basic Render Driver")).mostPixels).toBeLessThan(5e5);
});

test("nobody knows what an unknown one can do", () => {
  for (const name of ["", "WebKit WebGL", "Adreno (TM) 740"]) expect(strengthOf(name).begin, name).toBe("medium");
});

test("a slow start counts more than a good name, and a quick one does not make a weak one strong", () => {
  const strong = strengthOf("Apple M6"), weak = strengthOf("Intel(R) UHD Graphics 620");
  expect(strengthAfter(strong, 25)).toBe(strong);
  expect(strengthAfter(weak, 25)).toBe(weak);
  expect(strengthAfter(strong, 500)).toBe(weak);
  expect(strengthAfter(weak, 4000).mostPixels).toBeLessThan(weak.mostPixels);
});

test("a real GPU never counts as none on Direct3D", () => {
  const strong = strengthOf(angle("NVIDIA", "NVIDIA GeForce RTX 3060")), weak = strengthOf(angle("Intel", "Intel(R) UHD Graphics 620"));
  expect(strengthAfter(strong, 4000, true)).toBe(weak);
  expect(strengthAfter(weak, 4000, true)).toBe(weak);
});

test("Direct3D is known by the name of the GPU, or by Windows where the browser keeps that to itself", () => {
  const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", phone = "Mozilla/5.0 (Linux; Android 16; Pixel 10)";
  expect(isOnDirect3D(angle("Intel", "Intel(R) UHD Graphics 620"), windows)).toBe(true);
  expect(isOnDirect3D("Mozilla", windows)).toBe(true);
  expect(isOnDirect3D("ANGLE (NVIDIA, Vulkan 1.3.0 (NVIDIA GeForce RTX 3060), NVIDIA)", windows)).toBe(false);
  for (const [name, browser] of [["ANGLE (Apple, ANGLE Metal Renderer: Apple M6, Unspecified Version)", mac], ["Apple GPU", mac], ["", mac], ["Adreno (TM) 740", phone], ["", phone]] as const)
    expect(isOnDirect3D(name, browser), `${name}, ${browser}`).toBe(false);
});
