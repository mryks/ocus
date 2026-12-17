import type { Catalog, ExamPackage, LearningModule } from './content'

export function recognizesVersion(pkg: ExamPackage, version: string) {
  return pkg.contentVersion === version || !!pkg.runtimeHistory?.versions.some(v => v.contentVersion === version)
}

/** Keep newly released modules while accepting owner decisions based on this release. */
export function mergePublishedCatalog(released: Catalog, runtime: Catalog): Catalog {
  const modules = released.modules.map(module => {
    const remote = runtime.modules.find(m => m.id === module.id && m.title === module.title)
    const pkg = module.packages[0]
    return remote?.packages[0].id === pkg.id && recognizesVersion(remote.packages[0], pkg.contentVersion) ? remote : module
  })
  for (const module of runtime.modules) if (!modules.some(m => m.id === module.id)) modules.push(module)
  return { schemaVersion: 1, modules }
}

export function supportsAnswerReports(runtime: Catalog | null, module: LearningModule, pkg: ExamPackage, version = pkg.contentVersion) {
  const remote = runtime?.modules.find(m => m.id === module.id)?.packages.find(p => p.id === pkg.id)
  return !!remote && recognizesVersion(remote, version)
}
